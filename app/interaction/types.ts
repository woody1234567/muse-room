import type * as THREE from 'three'

/**
 * High-level interaction behavior types.
 * Kept intentionally generic so any object (chair, sofa, bed, bench, rug, shelf, etc.)
 * can opt in without coupling to a specific room or furniture catalog.
 */
export type InteractionKind = 'sit' | 'lie' | 'look' | 'emote'

/**
 * Declarative anchor attached to any THREE.Object3D (either registered via
 * InteractionRegistry or placed directly on `object.userData.interactions`).
 *
 * All offsets are defined in the target object's **local coordinate space**,
 * so moving, rotating, or scaling the object automatically updates the anchor.
 */
export interface InteractionAnchorSpec {
  /** Anchor ID within the object (combined with objectId as `${objectId}:${id}`). */
  id: string
  /** Generic behavior kind handled by the InteractionController. */
  kind: InteractionKind
  /** Display label shown in proximity prompt and UI lists. */
  label: string
  /** Optional label shown while currently occupying this anchor (e.g. '站起來' / '起床'). */
  exitLabel?: string
  /** Optional icon emoji or short glyph for UI. */
  icon?: string
  /**
   * Local-space anchor position on the object where the character should sit/lie/stand.
   * For `lie`, this represents the torso center on the surface; the character profile
   * offsets root position along local Z automatically.
   */
  localOffset: { x: number, y: number, z: number }
  /**
   * How `localOffset.y` is interpreted:
   * - 'local' (default): local Y coordinate transformed with the object's matrixWorld.
   * - 'ratio': interpolate between the object's world Box3 min.y (0) and max.y (1).
   */
  yMode?: 'local' | 'ratio'
  /**
   * Yaw rotation (radians) relative to the target object's world yaw.
   * `0` aligns the character's forward (+Z) with the object's local +Z.
   * For `lie`, `0` means feet toward +Z and head toward -Z (e.g. pillow side).
   */
  localYaw?: number
  /** Optional body pitch override (radians, around character's local X axis). */
  posePitch?: number
  /** Optional body roll override (radians, around character's local Z axis). */
  poseRoll?: number
  /** Optional extra Y adjustment (world meters) layered on top of the character pose profile. */
  poseOffsetY?: number
  /**
   * Optional local-space point where the character stands to approach/mount this anchor.
   * Also used as the proximity detection center when present.
   */
  approachLocalOffset?: { x: number, z: number }
  /**
   * Optional local-space point where the character steps off when exiting.
   * Defaults to the approach point (clamped through the collision resolver).
   */
  exitLocalOffset?: { x: number, y?: number, z: number }
  /** XZ detection radius (meters) for proximity prompts. */
  triggerRadius?: number
  /** Higher priority wins when multiple anchors overlap within triggerRadius. */
  priority?: number
  /**
   * Whether clicking directly on this 3D object triggers approaching & interacting.
   * Defaults to `true`. Set to `false` for large walkable floor surfaces (e.g. rugs).
   */
  clickToInteract?: boolean
  /** Optional animation clip overrides. */
  enterClip?: string
  loopClip?: string
  exitClip?: string
}

/**
 * Simplified marker users or future loaders can attach directly to `object.userData.interactable`.
 * Dimensions and surface height are inferred automatically from the object's Box3.
 */
export interface AutoInteractableTag {
  kind: InteractionKind
  id?: string
  label?: string
  exitLabel?: string
  icon?: string
  /** Relative surface height between Box3 min.y (0) and max.y (1). */
  surfaceHeightRatio?: number
  /** Local yaw offset relative to object facing direction (radians). */
  localYaw?: number
  /** Extra distance outside the object bounds for approach/exit (meters). */
  approachMargin?: number
  /** Which local side is open for approach: '+z' | '-z' | '+x' | '-x'. */
  approachSide?: '+z' | '-z' | '+x' | '-x'
  clickToInteract?: boolean
  triggerRadius?: number
  priority?: number
  loopClip?: string
}

/** Registered anchor bound to a live THREE.Object3D instance. */
export interface RegisteredAnchor {
  /** Globally unique key `${objectId}:${spec.id}`. */
  key: string
  objectId: string
  object: THREE.Object3D
  spec: InteractionAnchorSpec
}

/** World-space transform resolved dynamically from an anchor's owning Object3D. */
export interface ResolvedAnchorTransform {
  anchor: RegisteredAnchor
  /** Target surface/spot world position. */
  worldPos: THREE.Vector3
  /** Target character world yaw (radians). */
  worldYaw: number
  /** World-space point to walk to before mounting (XZ on floor). */
  approachPos: THREE.Vector3
  /** World-space point to step onto when exiting (XZ on floor). */
  exitPos: THREE.Vector3
}

/**
 * Character-specific contact offsets & default animations per InteractionKind.
 * Separating this from furniture specs lets any character interact with any object
 * without baking character dimensions into furniture definitions.
 */
export interface CharacterPoseProfile {
  sit: {
    /** Offset applied to character root Y relative to seat surface Y. */
    surfaceOffsetY: number
    /** Optional forward offset (meters) along target facing direction while seated. */
    forwardOffset: number
    enterClip?: string
    loopClip?: string
    exitClip?: string
    mountDuration: number
    exitDuration: number
    hopHeight: number
  }
  lie: {
    /** Offset applied to character root Y relative to mattress/floor surface Y (e.g. half plush depth). */
    surfaceOffsetY: number
    /** Pitch around character local X axis (-PI/2 = on back facing up, head toward -Z). */
    pitch: number
    /** Shift along target facing (+Z) so torso center aligns with anchor point. */
    centerOffsetZ: number
    enterClip?: string
    loopClip?: string
    exitClip?: string
    mountDuration: number
    exitDuration: number
    hopHeight: number
  }
  look: {
    defaultClip?: string
  }
  emote: {
    defaultClip?: string
  }
}

/** Lightweight serializable summary for UI prompts and quick-interact panels. */
export interface InteractableSummary {
  key: string
  objectId: string
  kind: InteractionKind
  label: string
  exitLabel: string
  icon: string
  isOccupied: boolean
  isApproaching: boolean
}

export type InteractionPhase = 'free' | 'approaching' | 'entering' | 'occupying' | 'exiting'

export interface InteractionAnimationRequest {
  clip: string
  loop: boolean
  clampWhenFinished?: boolean
  fade?: number
}
