import * as THREE from 'three'
import type {
  AutoInteractableTag,
  InteractableSummary,
  InteractionAnchorSpec,
  InteractionKind,
  RegisteredAnchor,
  ResolvedAnchorTransform
} from './types'

const DEFAULT_TRIGGER_RADIUS: Record<InteractionKind, number> = {
  sit: 0.95,
  lie: 1.15,
  look: 1.05,
  emote: 1.05
}

const DEFAULT_LABELS: Record<InteractionKind, { label: string, exitLabel: string, icon: string }> = {
  sit: { label: '坐下休息', exitLabel: '站起來', icon: '🪑' },
  lie: { label: '躺下休息', exitLabel: '起身', icon: '🛏️' },
  look: { label: '過去看看', exitLabel: '離開', icon: '👀' },
  emote: { label: '互動', exitLabel: '離開', icon: '✨' }
}

const _tmpVec = new THREE.Vector3()
const _tmpQuat = new THREE.Quaternion()
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ')
const _tmpBox = new THREE.Box3()
const _tmpSize = new THREE.Vector3()
const _tmpCenter = new THREE.Vector3()

/**
 * Helper to derive a generic InteractionAnchorSpec from ANY THREE.Object3D's Box3.
 * Useful when dynamically adding new chairs, sofas, benches, beds, cushions, or rugs
 * without hand-measuring vertex coordinates.
 */
export function createSurfaceAnchor(
  object: THREE.Object3D,
  tag: AutoInteractableTag
): InteractionAnchorSpec {
  object.updateMatrixWorld(true)

  // Compute local-space bounds by temporarily inspecting inverse-matrix-transformed box corners
  const worldBox = _tmpBox.setFromObject(object)
  const invWorld = new THREE.Matrix4().copy(object.matrixWorld).invert()
  const localBox = new THREE.Box3()

  const corners = [
    new THREE.Vector3(worldBox.min.x, worldBox.min.y, worldBox.min.z),
    new THREE.Vector3(worldBox.min.x, worldBox.min.y, worldBox.max.z),
    new THREE.Vector3(worldBox.min.x, worldBox.max.y, worldBox.min.z),
    new THREE.Vector3(worldBox.min.x, worldBox.max.y, worldBox.max.z),
    new THREE.Vector3(worldBox.max.x, worldBox.min.y, worldBox.min.z),
    new THREE.Vector3(worldBox.max.x, worldBox.min.y, worldBox.max.z),
    new THREE.Vector3(worldBox.max.x, worldBox.max.y, worldBox.min.z),
    new THREE.Vector3(worldBox.max.x, worldBox.max.y, worldBox.max.z)
  ]
  for (const c of corners) {
    localBox.expandByPoint(c.applyMatrix4(invWorld))
  }

  localBox.getSize(_tmpSize)
  localBox.getCenter(_tmpCenter)

  const heightRatio = tag.surfaceHeightRatio ?? (tag.kind === 'sit' ? 0.52 : tag.kind === 'lie' ? 0.55 : 0)
  const surfaceY = localBox.min.y + _tmpSize.y * heightRatio
  const margin = tag.approachMargin ?? 0.48
  const side = tag.approachSide ?? '+z'

  const approachLocalOffset = (() => {
    switch (side) {
      case '-z':
        return { x: _tmpCenter.x, z: localBox.min.z - margin }
      case '+x':
        return { x: localBox.max.x + margin, z: _tmpCenter.z }
      case '-x':
        return { x: localBox.min.x - margin, z: _tmpCenter.z }
      case '+z':
      default:
        return { x: _tmpCenter.x, z: localBox.max.z + margin }
    }
  })()

  const defaults = DEFAULT_LABELS[tag.kind]

  return {
    id: tag.id ?? `${tag.kind}-auto`,
    kind: tag.kind,
    label: tag.label ?? defaults.label,
    exitLabel: tag.exitLabel ?? defaults.exitLabel,
    icon: tag.icon ?? defaults.icon,
    localOffset: {
      x: _tmpCenter.x,
      y: surfaceY,
      z: _tmpCenter.z
    },
    localYaw: tag.localYaw ?? 0,
    approachLocalOffset,
    exitLocalOffset: { x: approachLocalOffset.x, y: 0, z: approachLocalOffset.z },
    triggerRadius: tag.triggerRadius ?? DEFAULT_TRIGGER_RADIUS[tag.kind],
    priority: tag.priority ?? 1,
    clickToInteract: tag.clickToInteract ?? true,
    loopClip: tag.loopClip
  }
}

/**
 * Decoupled registry managing interactable anchors attached to arbitrary THREE.Object3D instances.
 *
 * Objects can register in any of three ways:
 * 1. Explicit call: `registry.register(obj, specs)`
 * 2. Embedded metadata: `obj.userData.interactions = specs` + `registry.registerFromUserData(root)`
 * 3. Lightweight tag: `obj.userData.interactable = { kind: 'sit' }` + `registry.registerFromUserData(root)`
 */
export class InteractionRegistry {
  private anchors = new Map<string, RegisteredAnchor>()
  private objectsById = new Map<string, THREE.Object3D>()
  private objectToId = new WeakMap<THREE.Object3D, string>()
  private autoIdCounter = 0

  register(object: THREE.Object3D, specs?: InteractionAnchorSpec[], explicitObjectId?: string): RegisteredAnchor[] {
    const objectId = explicitObjectId || object.name || `interactable-${++this.autoIdCounter}`
    let resolvedSpecs = specs

    if (!resolvedSpecs || resolvedSpecs.length === 0) {
      const userDataSpecs = object.userData?.interactions as InteractionAnchorSpec[] | undefined
      if (Array.isArray(userDataSpecs) && userDataSpecs.length > 0) {
        resolvedSpecs = userDataSpecs
      } else {
        const autoTag = object.userData?.interactable as AutoInteractableTag | AutoInteractableTag[] | undefined
        if (autoTag) {
          const tags = Array.isArray(autoTag) ? autoTag : [autoTag]
          resolvedSpecs = tags.map((tag, idx) =>
            createSurfaceAnchor(object, { ...tag, id: tag.id ?? `${tag.kind}-${idx}` })
          )
        }
      }
    }

    if (!resolvedSpecs || resolvedSpecs.length === 0) return []

    // Clear previous entries for this objectId to avoid stale duplicates
    this.unregister(objectId)

    this.objectsById.set(objectId, object)
    this.objectToId.set(object, objectId)

    const registered: RegisteredAnchor[] = []
    for (const spec of resolvedSpecs) {
      const key = `${objectId}:${spec.id}`
      const entry: RegisteredAnchor = {
        key,
        objectId,
        object,
        spec
      }
      this.anchors.set(key, entry)
      registered.push(entry)
    }

    return registered
  }

  /**
   * Traverses an object hierarchy (e.g. a newly loaded glTF scene or room group)
   * and auto-registers every node carrying `userData.interactions` or `userData.interactable`.
   */
  registerFromUserData(root: THREE.Object3D): RegisteredAnchor[] {
    const added: RegisteredAnchor[] = []
    root.traverse((child) => {
      if (child.userData?.interactions || child.userData?.interactable) {
        added.push(...this.register(child))
      }
    })
    return added
  }

  unregister(objectId: string): void {
    const existing = this.objectsById.get(objectId)
    if (existing) {
      this.objectToId.delete(existing)
      this.objectsById.delete(objectId)
    }
    for (const [key, anchor] of this.anchors.entries()) {
      if (anchor.objectId === objectId) {
        this.anchors.delete(key)
      }
    }
  }

  clear(): void {
    this.anchors.clear()
    this.objectsById.clear()
    this.objectToId = new WeakMap<THREE.Object3D, string>()
  }

  getAnchor(key: string): RegisteredAnchor | undefined {
    return this.anchors.get(key)
  }

  getAllAnchors(): RegisteredAnchor[] {
    return Array.from(this.anchors.values())
  }

  /**
   * Returns all objects that have at least one click-enabled anchor (for raycasting).
   */
  getClickableObjects(): THREE.Object3D[] {
    const clickableIds = new Set<string>()
    for (const anchor of this.anchors.values()) {
      if (anchor.spec.clickToInteract !== false) {
        clickableIds.add(anchor.objectId)
      }
    }
    const result: THREE.Object3D[] = []
    for (const id of clickableIds) {
      const obj = this.objectsById.get(id)
      if (obj) result.push(obj)
    }
    return result
  }

  /**
   * Given a raycast hit object (usually a child Mesh) and world hit point,
   * finds the owning registered object and selects the closest/highest-priority
   * click-enabled anchor on that object.
   */
  findAnchorForHit(hitObject: THREE.Object3D, hitPoint?: THREE.Vector3): RegisteredAnchor | null {
    let curr: THREE.Object3D | null = hitObject
    let objectId: string | undefined

    while (curr) {
      objectId = this.objectToId.get(curr)
      if (objectId) break
      curr = curr.parent
    }

    if (!objectId) return null

    const candidates: RegisteredAnchor[] = []
    for (const anchor of this.anchors.values()) {
      if (anchor.objectId === objectId && anchor.spec.clickToInteract !== false) {
        candidates.push(anchor)
      }
    }
    if (candidates.length === 0) return null
    if (candidates.length === 1) return candidates[0]!

    // Prefer closest anchor to the clicked point; break ties by priority
    let best: RegisteredAnchor | null = null
    let bestScore = Infinity
    for (const anchor of candidates) {
      const resolved = this.resolveAnchor(anchor)
      const dist = hitPoint
        ? Math.hypot(resolved.worldPos.x - hitPoint.x, resolved.worldPos.z - hitPoint.z)
        : 0
      const priorityBonus = (anchor.spec.priority ?? 0) * 0.15
      const score = dist - priorityBonus
      if (score < bestScore) {
        bestScore = score
        best = anchor
      }
    }
    return best
  }

  /**
   * Computes live world-space coordinates for an anchor from its owning Object3D.
   */
  resolveAnchor(anchor: RegisteredAnchor): ResolvedAnchorTransform {
    const { object, spec } = anchor
    object.updateMatrixWorld(true)

    // World position of the anchor surface/spot
    _tmpVec.set(spec.localOffset.x, spec.localOffset.y, spec.localOffset.z)
    const worldPos = _tmpVec.clone().applyMatrix4(object.matrixWorld)

    if (spec.yMode === 'ratio') {
      _tmpBox.setFromObject(object)
      worldPos.y = THREE.MathUtils.lerp(_tmpBox.min.y, _tmpBox.max.y, spec.localOffset.y)
    }

    // World yaw derived from the object's world quaternion + spec.localYaw
    object.getWorldQuaternion(_tmpQuat)
    _tmpEuler.setFromQuaternion(_tmpQuat, 'YXZ')
    const worldYaw = _tmpEuler.y + (spec.localYaw ?? 0)

    // Approach position (floor XZ)
    const approachPos = spec.approachLocalOffset
      ? new THREE.Vector3(spec.approachLocalOffset.x, 0, spec.approachLocalOffset.z)
          .applyMatrix4(object.matrixWorld)
      : worldPos.clone()
    approachPos.y = 0

    // Exit position (floor XZ)
    const exitPos = spec.exitLocalOffset
      ? new THREE.Vector3(spec.exitLocalOffset.x, spec.exitLocalOffset.y ?? 0, spec.exitLocalOffset.z)
          .applyMatrix4(object.matrixWorld)
      : approachPos.clone()
    exitPos.y = spec.exitLocalOffset?.y ?? 0

    return {
      anchor,
      worldPos,
      worldYaw,
      approachPos,
      exitPos
    }
  }

  /**
   * Finds the best anchor whose proximity zone contains `characterPos` (XZ distance).
   */
  findNearestAnchor(characterPos: THREE.Vector3): RegisteredAnchor | null {
    let best: RegisteredAnchor | null = null
    let bestScore = -Infinity

    for (const anchor of this.anchors.values()) {
      const resolved = this.resolveAnchor(anchor)
      const radius = anchor.spec.triggerRadius ?? DEFAULT_TRIGGER_RADIUS[anchor.spec.kind]
      const distToApproach = Math.hypot(
        resolved.approachPos.x - characterPos.x,
        resolved.approachPos.z - characterPos.z
      )
      const distToCenter = Math.hypot(
        resolved.worldPos.x - characterPos.x,
        resolved.worldPos.z - characterPos.z
      )
      const dist = Math.min(distToApproach, distToCenter)
      if (dist > radius) continue

      const priority = anchor.spec.priority ?? 0
      // Priority dominates softly, distance refines within the same priority tier
      const score = priority * 10 - dist
      if (score > bestScore) {
        bestScore = score
        best = anchor
      }
    }

    return best
  }

  getSummaries(occupiedKey: string | null, approachingKey: string | null): InteractableSummary[] {
    return this.getAllAnchors()
      .sort((a, b) => (b.spec.priority ?? 0) - (a.spec.priority ?? 0))
      .map((anchor) => {
        const defaults = DEFAULT_LABELS[anchor.spec.kind]
        return {
          key: anchor.key,
          objectId: anchor.objectId,
          kind: anchor.spec.kind,
          label: anchor.spec.label,
          exitLabel: anchor.spec.exitLabel ?? defaults.exitLabel,
          icon: anchor.spec.icon ?? defaults.icon,
          isOccupied: anchor.key === occupiedKey,
          isApproaching: anchor.key === approachingKey
        }
      })
  }
}
