import type { CharacterPoseProfile, InteractionAnchorSpec } from './types'

/**
 * Character contact & pose profile for Muse (`Cream_Plush_v2.glb` at scale 0.52).
 * Furniture objects only declare WHERE their surface is — Muse's profile handles
 * bone/root offsets, lying pitch, and default clips so future characters or objects
 * stay completely decoupled from each other.
 */
export const MUSE_POSE_PROFILE: CharacterPoseProfile = {
  sit: {
    // In `Sit_Idle`, Root drops -0.14 * 0.52 = -0.073m; body bottom sits ~0.058m above root Y.
    surfaceOffsetY: -0.056,
    forwardOffset: 0,
    enterClip: 'Sit_Down',
    loopClip: 'Sit_Idle',
    exitClip: 'Stand_Up',
    mountDuration: 0.4,
    exitDuration: 0.36,
    hopHeight: 0.2
  },
  lie: {
    // Plush back extends ~0.240m behind local origin; keep a cozy 8mm sink into soft surfaces.
    surfaceOffsetY: 0.232,
    // Rotate back onto surface, face pointing up (+Y), head pointing toward local -Z (pillows).
    pitch: -Math.PI / 2,
    // Shift root toward feet (+Z) so Muse's torso center lands on the anchor point.
    centerOffsetZ: 0.46,
    loopClip: 'Sleep',
    mountDuration: 0.52,
    exitDuration: 0.42,
    hopHeight: 0.26
  },
  look: {
    defaultClip: 'Curious'
  },
  emote: {
    defaultClip: 'Wave'
  }
}

/**
 * Declarative interaction anchors for the current room's furniture IDs.
 * Every offset is expressed in the **furniture object's own local space**,
 * so moving, rotating, or scaling any item automatically updates its anchors.
 *
 * To add interactions to a future object, you can either:
 * - Add an entry keyed by its object ID here, OR
 * - Attach `userData.interactions = [...]` / `userData.interactable = { kind: 'sit' | 'lie' }`
 *   directly on the Three.js Object3D before calling `registry.registerFromUserData(root)`.
 */
export const ROOM_INTERACTION_SPECS: Record<string, InteractionAnchorSpec[]> = {
  chair: [
    {
      id: 'seat',
      kind: 'sit',
      label: '坐在椅子上',
      exitLabel: '離開椅子',
      icon: '🪑',
      // office-chair seat cushion top measures y=0.462, backrest front z=-0.075, faces local +Z
      localOffset: { x: 0, y: 0.462, z: 0.05 },
      localYaw: 0,
      // Open room side behind the chair (-Z in chair local space)
      approachLocalOffset: { x: 0, z: -0.78 },
      exitLocalOffset: { x: 0, y: 0, z: -0.78 },
      triggerRadius: 1.0,
      priority: 12,
      clickToInteract: true
    }
  ],
  bed: [
    {
      id: 'lie',
      kind: 'lie',
      label: '躺在床上睡覺',
      exitLabel: '起床',
      icon: '🛏️',
      // bed duvet average top y=0.585, pillows at z=-0.78, headboard at z=-1.03
      // Placing torso center at z=-0.06 nests Muse's head nicely beside the pillows
      localOffset: { x: 0, y: 0.585, z: -0.06 },
      localYaw: 0,
      // Slight upward head tilt so Muse rests naturally on the pillow edge
      posePitch: -Math.PI / 2 + 0.07,
      // Open floor beside the left edge of the bed (avoids nightstand)
      approachLocalOffset: { x: -1.18, z: 0.58 },
      exitLocalOffset: { x: -1.18, y: 0, z: 0.58 },
      triggerRadius: 1.05,
      priority: 11,
      clickToInteract: true
    },
    {
      id: 'edge-sit',
      kind: 'sit',
      label: '坐在床邊',
      exitLabel: '站起來',
      icon: '🛋️',
      // Perched at the foot edge facing out into the room (+Z)
      localOffset: { x: -0.22, y: 0.56, z: 0.94 },
      localYaw: 0,
      approachLocalOffset: { x: -0.22, z: 1.56 },
      exitLocalOffset: { x: -0.22, y: 0, z: 1.56 },
      triggerRadius: 0.95,
      priority: 9,
      clickToInteract: true
    }
  ],
  rug: [
    {
      id: 'sit',
      kind: 'sit',
      label: '坐在地毯上',
      exitLabel: '站起來',
      icon: '🧶',
      // wool-rug top y=0.023; clickToInteract=false keeps normal floor click-to-move on the rug
      localOffset: { x: 0.0, y: 0.023, z: -0.25 },
      localYaw: -Math.PI / 2 + 0.35,
      triggerRadius: 0.65,
      priority: 3,
      clickToInteract: false
    },
    {
      id: 'nap',
      kind: 'lie',
      label: '躺在地毯發呆',
      exitLabel: '爬起來',
      icon: '🌙',
      localOffset: { x: -0.35, y: 0.023, z: 0.45 },
      localYaw: Math.PI / 4,
      posePitch: -Math.PI / 2,
      triggerRadius: 0.65,
      priority: 2,
      clickToInteract: false
    }
  ],
  desk: [
    {
      id: 'window-wave',
      kind: 'look',
      label: '向窗外揮手',
      icon: '🪟',
      // Desk sits under the window facing +X (local +Z). Local -Z points straight out the window (-X).
      localOffset: { x: -0.92, y: 0, z: 0.88 },
      localYaw: Math.PI,
      approachLocalOffset: { x: -0.92, z: 0.88 },
      triggerRadius: 0.95,
      priority: 5,
      clickToInteract: true,
      loopClip: 'Wave'
    }
  ],
  bookcase: [
    {
      id: 'browse',
      kind: 'look',
      label: '看看書架',
      icon: '📚',
      localOffset: { x: 0, y: 0, z: 0.68 },
      localYaw: Math.PI,
      approachLocalOffset: { x: 0, z: 0.68 },
      triggerRadius: 0.95,
      priority: 4,
      clickToInteract: true,
      loopClip: 'Curious'
    }
  ],
  plant: [
    {
      id: 'admire',
      kind: 'look',
      label: '欣賞小盆栽',
      icon: '🪴',
      localOffset: { x: 0.16, y: 0, z: 0.78 },
      localYaw: Math.PI,
      approachLocalOffset: { x: 0.16, z: 0.78 },
      triggerRadius: 0.95,
      priority: 4,
      clickToInteract: true,
      loopClip: 'Happy'
    }
  ]
}
