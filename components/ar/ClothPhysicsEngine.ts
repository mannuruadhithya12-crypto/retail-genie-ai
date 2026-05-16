import * as THREE from 'three';

export interface PhysicsParams {
  stiffness: number;   // How strongly it returns to original shape
  damping: number;     // How quickly motion decays
  gravity: number;     // Downward force
  mass: number;        // Simulated mass of the fabric
  wind?: boolean;      // Optional wind effect
}

export class ClothPhysicsEngine {
  private params: PhysicsParams;
  private originalPositions: Float32Array | null = null;
  private velocities: Float32Array | null = null;
  private time: number = 0;

  constructor(params: PhysicsParams = { stiffness: 1.5, damping: 0.85, gravity: 9.8, mass: 1.0, wind: false }) {
    this.params = params;
  }

  public updateVertices(geometry: THREE.BufferGeometry, movementDelta: THREE.Vector3, deltaTime: number) {
    if (!geometry.attributes.position) return;
    
    // Clamp delta time to prevent physics explosions during lag spikes
    const dt = Math.min(deltaTime, 0.05);
    
    const positionAttribute = geometry.attributes.position as THREE.BufferAttribute;
    const positions = positionAttribute.array as Float32Array;
    const count = positionAttribute.count;

    if (!this.originalPositions) {
      this.originalPositions = new Float32Array(positions);
      this.velocities = new Float32Array(count * 3);
    }

    this.time += dt;

    // 1. Pre-calculate constant forces and factors outside the loop (O(1) vs O(N))
    const invMass = 1 / this.params.mass;
    const inertiaX = -movementDelta.x * invMass * 1500;
    const inertiaY = -movementDelta.y * invMass * 1500;
    const inertiaZ = -movementDelta.z * invMass * 1500;
    const gravityForceY = -this.params.gravity * 20;
    const springConstant = this.params.stiffness * 50;
    const damping = this.params.damping;

    const velocities = this.velocities!;
    const originalPositions = this.originalPositions!;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const restX = originalPositions[i3];
      const restY = originalPositions[i3 + 1];
      const restZ = originalPositions[i3 + 2];
      
      // Calculate how free this vertex is to move. 
      // Vertices near the top (y > 0) are pinned to the body.
      let swingFactor = 0;
      if (restY < 0.2) {
        swingFactor = Math.pow(Math.abs(restY - 0.2) + 0.1, 1.5) * 0.15;
      }

      if (swingFactor > 0) {
        const curX = positions[i3];
        const curY = positions[i3 + 1];
        const curZ = positions[i3 + 2];

        let windForceX = 0;
        let windForceZ = 0;

        if (this.params.wind) {
          windForceX = Math.sin(this.time * 2 + restY * 5) * 2;
          windForceZ = Math.cos(this.time * 1.5 + restX * 5) * 2;
        }

        const swingDt = swingFactor * dt;

        // 2. Direct array manipulation (avoids fromBufferAttribute / setXYZ overhead)
        // Apply External Forces (Inertia + Wind + Gravity)
        velocities[i3] += (inertiaX + windForceX) * swingDt;
        velocities[i3 + 1] += (inertiaY + gravityForceY) * swingDt;
        velocities[i3 + 2] += (inertiaZ + windForceZ) * swingDt;

        // Integration
        positions[i3] += velocities[i3] * dt;
        positions[i3 + 1] += velocities[i3 + 1] * dt;
        positions[i3 + 2] += velocities[i3 + 2] * dt;

        // 3. Structural Spring (return to original local position)
        const springDt = springConstant * dt;
        velocities[i3] += (restX - positions[i3]) * springDt;
        velocities[i3 + 1] += (restY - positions[i3 + 1]) * springDt;
        velocities[i3 + 2] += (restZ - positions[i3 + 2]) * springDt;

        // 4. Damping
        velocities[i3] *= damping;
        velocities[i3 + 1] *= damping;
        velocities[i3 + 2] *= damping;
      }
    }
    
    positionAttribute.needsUpdate = true;
    // Note: computeVertexNormals is still expensive but necessary for lighting.
    geometry.computeVertexNormals();
  }
}
