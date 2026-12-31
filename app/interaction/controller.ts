import * as THREE from 'three'
import type { InteractionRegistry } from './registry'
import type {
  CharacterPoseProfile,
  InteractionAnimationRequest,
  InteractionPhase,
  RegisteredAnchor
} from './types'

export interface ControllerCallbacks {
  resolveSafeFloor: (x: number, z: number) => { x: number, z: number }
  playAnimation: (req: InteractionAnimationRequest) => void
  onPhaseChange?: (phase: InteractionPhase, anchor: RegisteredAnchor | null) => void
  /** Optional clip durations lookup (seconds) so transitions match real clip length. */
  getClipDuration?: (name: string) => number | undefined
}

export interface ControllerStepOutput {
  phase: InteractionPhase
  /** When true, the controller owns world position & yaw (skip free locomotion / collisions). */
  controlsTransform: boolean
  pos: THREE.Vector3
  yaw: number
  /** Local pitch/roll applied to the character's pose pivot (independent of world yaw). */
  posePitch: number
  poseRoll: number
  /** Active anchor if approaching/entering/occupying/exiting. */
  activeAnchor: RegisteredAnchor | null
  /** Optional walk target when in 'approaching' phase. */
  approachTarget: THREE.Vector3 | null
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI
  return a + diff * t
}

/**
 * Character-side state machine for interacting with any RegisteredAnchor.
 * Supports:
 * - Auto-approaching an anchor before mounting
 * - Smooth arc transitions onto elevated surfaces (chair seats, beds, benches, etc.)
 * - Lying down via pose pivot rotation without touching AnimationMixer tracks
 * - Switching smoothly from one occupied object directly to another
 * - Clean dismounting back onto a collision-safe floor coordinate
 */
export class InteractionController {
  private phase: InteractionPhase = 'free'
  private activeAnchor: RegisteredAnchor | null = null
  private pendingAnchor: RegisteredAnchor | null = null

  private transitionElapsed = 0
  private transitionDuration = 0.35
  private hopHeight = 0

  private fromPos = new THREE.Vector3()
  private toPos = new THREE.Vector3()
  private fromYaw = 0
  private toYaw = 0
  private fromPitch = 0
  private toPitch = 0
  private fromRoll = 0
  private toRoll = 0

  private currentPos = new THREE.Vector3()
  private currentYaw = 0
  private currentPitch = 0
  private currentRoll = 0

  private sitEnterTimer = 0
  private lookTimer = 0
  private approachTarget = new THREE.Vector3()

  constructor(
    private registry: InteractionRegistry,
    private profile: CharacterPoseProfile,
    private callbacks: ControllerCallbacks
  ) {}

  getPhase(): InteractionPhase {
    return this.phase
  }

  getActiveAnchor(): RegisteredAnchor | null {
    return this.activeAnchor
  }

  getOccupiedKey(): string | null {
    return this.phase === 'occupying' || this.phase === 'entering'
      ? (this.activeAnchor?.key ?? null)
      : null
  }

  getApproachingKey(): string | null {
    return this.phase === 'approaching'
      ? (this.activeAnchor?.key ?? null)
      : null
  }

  isBusy(): boolean {
    return this.phase !== 'free'
  }

  isMounted(): boolean {
    return this.phase === 'entering' || this.phase === 'occupying' || this.phase === 'exiting'
  }

  /**
   * Computes the character's target root transform + pose pivot rotation for a given anchor.
   */
  private computeMountPose(anchor: RegisteredAnchor): {
    pos: THREE.Vector3
    yaw: number
    pitch: number
    roll: number
    duration: number
    hopHeight: number
  } {
    const resolved = this.registry.resolveAnchor(anchor)
    const { spec } = anchor
    const yaw = resolved.worldYaw
    const pos = resolved.worldPos.clone()

    if (spec.kind === 'sit') {
      const p = this.profile.sit
      pos.y += p.surfaceOffsetY + (spec.poseOffsetY ?? 0)
      if (p.forwardOffset !== 0) {
        pos.x += Math.sin(yaw) * p.forwardOffset
        pos.z += Math.cos(yaw) * p.forwardOffset
      }
      return {
        pos,
        yaw,
        pitch: spec.posePitch ?? 0,
        roll: spec.poseRoll ?? 0,
        duration: p.mountDuration,
        hopHeight: p.hopHeight
      }
    }

    if (spec.kind === 'lie') {
      const p = this.profile.lie
      pos.y += p.surfaceOffsetY + (spec.poseOffsetY ?? 0)
      // Shift root forward along character facing (+Z in anchor space) so torso center aligns on anchor
      if (p.centerOffsetZ !== 0) {
        pos.x += Math.sin(yaw) * p.centerOffsetZ
        pos.z += Math.cos(yaw) * p.centerOffsetZ
      }
      return {
        pos,
        yaw,
        pitch: spec.posePitch ?? p.pitch,
        roll: spec.poseRoll ?? 0,
        duration: p.mountDuration,
        hopHeight: p.hopHeight
      }
    }

    // 'look' / 'emote' stay grounded on the floor
    pos.y = 0
    return {
      pos,
      yaw,
      pitch: spec.posePitch ?? 0,
      roll: spec.poseRoll ?? 0,
      duration: 0.22,
      hopHeight: 0
    }
  }

  /**
   * Starts interacting with an anchor.
   * If already occupying this same anchor, exits it (toggle behavior).
   * If occupying a different anchor, exits first and then walks to the new anchor.
   */
  requestInteraction(
    anchor: RegisteredAnchor,
    charPos: THREE.Vector3,
    charYaw: number,
    options?: { skipApproach?: boolean }
  ): void {
    // Toggle off if already occupying the same anchor
    if (this.activeAnchor?.key === anchor.key && (this.phase === 'occupying' || this.phase === 'entering')) {
      this.exitInteraction(charPos, charYaw)
      return
    }

    // If currently mounted on a different object, dismount first then queue the next one
    if (this.isMounted()) {
      this.pendingAnchor = anchor
      this.exitInteraction(charPos, charYaw)
      return
    }

    this.pendingAnchor = null
    this.activeAnchor = anchor
    this.currentPos.copy(charPos)
    this.currentYaw = charYaw

    const resolved = this.registry.resolveAnchor(anchor)
    const safeApproach = this.callbacks.resolveSafeFloor(resolved.approachPos.x, resolved.approachPos.z)
    this.approachTarget.set(safeApproach.x, 0, safeApproach.z)

    const dist = Math.hypot(charPos.x - safeApproach.x, charPos.z - safeApproach.z)
    if (options?.skipApproach || dist < 0.32) {
      this.beginEnter(anchor, charPos, charYaw)
    } else {
      this.setPhase('approaching', anchor)
    }
  }

  /**
   * Cancels walking toward an anchor (e.g. when user starts using WASD or clicks the floor).
   */
  cancelApproach(): void {
    if (this.phase === 'approaching') {
      this.activeAnchor = null
      this.pendingAnchor = null
      this.setPhase('free', null)
    }
  }

  /**
   * Force-resets controller state immediately (used by "Reset position").
   */
  reset(): void {
    this.phase = 'free'
    this.activeAnchor = null
    this.pendingAnchor = null
    this.currentPitch = 0
    this.currentRoll = 0
    this.sitEnterTimer = 0
    this.lookTimer = 0
    this.callbacks.onPhaseChange?.('free', null)
  }

  private beginEnter(anchor: RegisteredAnchor, charPos: THREE.Vector3, charYaw: number): void {
    const { spec } = anchor

    // Look / emote interactions don't mount onto a surface — turn and play clip once
    if (spec.kind === 'look' || spec.kind === 'emote') {
      const resolved = this.registry.resolveAnchor(anchor)
      const clip = spec.loopClip
        ?? (spec.kind === 'look' ? this.profile.look.defaultClip : this.profile.emote.defaultClip)
        ?? 'Wave'
      this.currentPos.copy(charPos)
      this.currentYaw = resolved.worldYaw
      this.currentPitch = 0
      this.currentRoll = 0
      this.lookTimer = Math.max((this.callbacks.getClipDuration?.(clip) ?? 1.2) - 0.12, 0.5)
      this.callbacks.playAnimation({ clip, loop: false, fade: 0.2 })
      this.setPhase('occupying', anchor)
      return
    }

    const target = this.computeMountPose(anchor)
    this.fromPos.copy(charPos)
    this.toPos.copy(target.pos)
    this.fromYaw = charYaw
    this.toYaw = target.yaw
    this.fromPitch = this.currentPitch
    this.toPitch = target.pitch
    this.fromRoll = this.currentRoll
    this.toRoll = target.roll
    this.transitionElapsed = 0
    this.transitionDuration = target.duration
    this.hopHeight = target.hopHeight

    // Choose enter/loop animation
    if (spec.kind === 'sit') {
      const enterClip = spec.enterClip ?? this.profile.sit.enterClip
      const loopClip = spec.loopClip ?? this.profile.sit.loopClip ?? 'Sit_Idle'
      if (enterClip) {
        this.callbacks.playAnimation({ clip: enterClip, loop: false, clampWhenFinished: true, fade: 0.22 })
        this.sitEnterTimer = Math.max((this.callbacks.getClipDuration?.(enterClip) ?? 0.9) - 0.08, 0.25)
      } else {
        this.callbacks.playAnimation({ clip: loopClip, loop: true, fade: 0.28 })
        this.sitEnterTimer = 0
      }
    } else if (spec.kind === 'lie') {
      const loopClip = spec.loopClip ?? this.profile.lie.loopClip ?? 'Sleep'
      this.callbacks.playAnimation({ clip: loopClip, loop: true, fade: 0.35 })
      this.sitEnterTimer = 0
    }

    this.setPhase('entering', anchor)
  }

  /**
   * Smoothly exits the current interaction back to a safe floor spot.
   */
  exitInteraction(charPos: THREE.Vector3, charYaw: number, options?: { keepPending?: boolean }): void {
    if (!options?.keepPending && this.phase === 'exiting') return

    if (this.phase === 'approaching') {
      this.cancelApproach()
      return
    }
    if (this.phase === 'free' || !this.activeAnchor) {
      return
    }

    const anchor = this.activeAnchor
    const { spec } = anchor

    // Look/emote simply returns to free state immediately
    if (spec.kind === 'look' || spec.kind === 'emote') {
      this.activeAnchor = null
      this.callbacks.playAnimation({ clip: 'Idle', loop: true, fade: 0.24 })
      this.setPhase('free', null)
      return
    }

    const resolved = this.registry.resolveAnchor(anchor)
    const safeExit = this.callbacks.resolveSafeFloor(resolved.exitPos.x, resolved.exitPos.z)

    this.fromPos.copy(this.phase === 'occupying' ? this.currentPos : charPos)
    this.toPos.set(safeExit.x, 0, safeExit.z)
    this.fromYaw = this.phase === 'occupying' ? this.currentYaw : charYaw
    this.toYaw = Math.atan2(this.toPos.x - this.fromPos.x, this.toPos.z - this.fromPos.z)
    if (Math.hypot(this.toPos.x - this.fromPos.x, this.toPos.z - this.fromPos.z) < 0.05) {
      this.toYaw = this.fromYaw
    }
    this.fromPitch = this.currentPitch
    this.toPitch = 0
    this.fromRoll = this.currentRoll
    this.toRoll = 0
    this.transitionElapsed = 0
    this.transitionDuration = spec.kind === 'lie'
      ? this.profile.lie.exitDuration
      : this.profile.sit.exitDuration
    this.hopHeight = spec.kind === 'lie'
      ? this.profile.lie.hopHeight * 0.75
      : this.profile.sit.hopHeight * 0.65
    this.sitEnterTimer = 0

    const exitClip = spec.exitClip ?? (spec.kind === 'sit' ? this.profile.sit.exitClip : undefined)
    if (exitClip) {
      this.callbacks.playAnimation({ clip: exitClip, loop: false, fade: 0.2 })
    } else {
      this.callbacks.playAnimation({ clip: 'Idle', loop: true, fade: 0.26 })
    }

    this.setPhase('exiting', anchor)
  }

  /**
   * Advances the interaction state machine once per frame.
   */
  update(dt: number, charPos: THREE.Vector3, charYaw: number): ControllerStepOutput {
    if (this.phase === 'free' || !this.activeAnchor) {
      // Gently decay residual pose tilt if any
      if (Math.abs(this.currentPitch) > 0.001 || Math.abs(this.currentRoll) > 0.001) {
        this.currentPitch = THREE.MathUtils.lerp(this.currentPitch, 0, Math.min(1, dt * 10))
        this.currentRoll = THREE.MathUtils.lerp(this.currentRoll, 0, Math.min(1, dt * 10))
      } else {
        this.currentPitch = 0
        this.currentRoll = 0
      }
      return {
        phase: 'free',
        controlsTransform: false,
        pos: charPos,
        yaw: charYaw,
        posePitch: this.currentPitch,
        poseRoll: this.currentRoll,
        activeAnchor: null,
        approachTarget: null
      }
    }

    if (this.phase === 'approaching') {
      const dist = Math.hypot(this.approachTarget.x - charPos.x, this.approachTarget.z - charPos.z)
      if (dist < 0.26) {
        this.beginEnter(this.activeAnchor, charPos, charYaw)
      } else {
        return {
          phase: 'approaching',
          controlsTransform: false,
          pos: charPos,
          yaw: charYaw,
          posePitch: 0,
          poseRoll: 0,
          activeAnchor: this.activeAnchor,
          approachTarget: this.approachTarget
        }
      }
    }

    if (this.phase === 'entering') {
      // Keep target synced in case the furniture moved/rotated mid-transition
      const target = this.computeMountPose(this.activeAnchor)
      this.toPos.copy(target.pos)
      this.toYaw = target.yaw
      this.toPitch = target.pitch
      this.toRoll = target.roll

      this.transitionElapsed = Math.min(this.transitionDuration, this.transitionElapsed + dt)
      const rawT = this.transitionDuration > 0 ? this.transitionElapsed / this.transitionDuration : 1
      const t = easeInOutCubic(rawT)
      const arc = Math.sin(rawT * Math.PI) * this.hopHeight

      this.currentPos.lerpVectors(this.fromPos, this.toPos, t)
      this.currentPos.y += arc
      this.currentYaw = lerpAngle(this.fromYaw, this.toYaw, t)
      this.currentPitch = THREE.MathUtils.lerp(this.fromPitch, this.toPitch, t)
      this.currentRoll = THREE.MathUtils.lerp(this.fromRoll, this.toRoll, t)

      if (this.sitEnterTimer > 0) {
        this.sitEnterTimer -= dt
      }

      if (rawT >= 1) {
        this.currentPos.copy(this.toPos)
        this.currentYaw = this.toYaw
        this.currentPitch = this.toPitch
        this.currentRoll = this.toRoll
        this.setPhase('occupying', this.activeAnchor)
      }

      return {
        phase: this.phase,
        controlsTransform: true,
        pos: this.currentPos,
        yaw: this.currentYaw,
        posePitch: this.currentPitch,
        poseRoll: this.currentRoll,
        activeAnchor: this.activeAnchor,
        approachTarget: null
      }
    }

    if (this.phase === 'occupying') {
      const { spec } = this.activeAnchor

      if (spec.kind === 'look' || spec.kind === 'emote') {
        this.lookTimer -= dt
        if (this.lookTimer <= 0) {
          this.activeAnchor = null
          this.callbacks.playAnimation({ clip: 'Idle', loop: true, fade: 0.24 })
          this.setPhase('free', null)
          return {
            phase: 'free',
            controlsTransform: false,
            pos: charPos,
            yaw: charYaw,
            posePitch: 0,
            poseRoll: 0,
            activeAnchor: null,
            approachTarget: null
          }
        }
        return {
          phase: 'occupying',
          controlsTransform: true,
          pos: this.currentPos,
          yaw: this.currentYaw,
          posePitch: 0,
          poseRoll: 0,
          activeAnchor: this.activeAnchor,
          approachTarget: null
        }
      }

      // Transition sit_down -> sit_idle once enter clip finishes
      if (spec.kind === 'sit' && this.sitEnterTimer > 0) {
        this.sitEnterTimer -= dt
        if (this.sitEnterTimer <= 0) {
          const loopClip = spec.loopClip ?? this.profile.sit.loopClip ?? 'Sit_Idle'
          this.callbacks.playAnimation({ clip: loopClip, loop: true, fade: 0.16 })
        }
      }

      // Continuously follow the owning object's world transform (supports moving/rotating furniture!)
      const liveTarget = this.computeMountPose(this.activeAnchor)
      this.currentPos.copy(liveTarget.pos)
      this.currentYaw = liveTarget.yaw
      this.currentPitch = liveTarget.pitch
      this.currentRoll = liveTarget.roll

      return {
        phase: 'occupying',
        controlsTransform: true,
        pos: this.currentPos,
        yaw: this.currentYaw,
        posePitch: this.currentPitch,
        poseRoll: this.currentRoll,
        activeAnchor: this.activeAnchor,
        approachTarget: null
      }
    }

    // phase === 'exiting'
    this.transitionElapsed = Math.min(this.transitionDuration, this.transitionElapsed + dt)
    const rawT = this.transitionDuration > 0 ? this.transitionElapsed / this.transitionDuration : 1
    const t = easeInOutCubic(rawT)
    const arc = Math.sin(rawT * Math.PI) * this.hopHeight

    this.currentPos.lerpVectors(this.fromPos, this.toPos, t)
    this.currentPos.y += arc
    this.currentYaw = lerpAngle(this.fromYaw, this.toYaw, t)
    this.currentPitch = THREE.MathUtils.lerp(this.fromPitch, this.toPitch, t)
    this.currentRoll = THREE.MathUtils.lerp(this.fromRoll, this.toRoll, t)

    if (rawT >= 1) {
      this.currentPos.copy(this.toPos)
      this.currentYaw = this.toYaw
      this.currentPitch = 0
      this.currentRoll = 0

      const nextAnchor = this.pendingAnchor
      this.pendingAnchor = null
      this.activeAnchor = null

      if (nextAnchor) {
        // Clear 'exiting' phase before chaining so requestInteraction doesn't re-queue itself
        this.phase = 'free'
        this.requestInteraction(nextAnchor, this.currentPos, this.currentYaw)
        return {
          phase: this.phase,
          controlsTransform: this.isMounted(),
          pos: this.currentPos,
          yaw: this.currentYaw,
          posePitch: this.currentPitch,
          poseRoll: this.currentRoll,
          activeAnchor: this.activeAnchor,
          approachTarget: this.phase === 'approaching' ? this.approachTarget : null
        }
      }

      this.callbacks.playAnimation({ clip: 'Idle', loop: true, fade: 0.22 })
      this.setPhase('free', null)
      return {
        phase: 'free',
        controlsTransform: false,
        pos: this.currentPos,
        yaw: this.currentYaw,
        posePitch: 0,
        poseRoll: 0,
        activeAnchor: null,
        approachTarget: null
      }
    }

    return {
      phase: 'exiting',
      controlsTransform: true,
      pos: this.currentPos,
      yaw: this.currentYaw,
      posePitch: this.currentPitch,
      poseRoll: this.currentRoll,
      activeAnchor: this.activeAnchor,
      approachTarget: null
    }
  }

  private setPhase(phase: InteractionPhase, anchor: RegisteredAnchor | null): void {
    if (this.phase === phase && this.activeAnchor?.key === anchor?.key) return
    this.phase = phase
    this.callbacks.onPhaseChange?.(phase, anchor)
  }
}
