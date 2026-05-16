import React, { useRef, useState, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { Garment } from './GarmentLayerManager';
import { ClothPhysicsEngine } from './ClothPhysicsEngine';
import type { Results } from '@mediapipe/pose';

interface ClothingRendererProps {
  garment: Garment;
  poseResults: Results | null;
}

function GLTFModel({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  return <primitive object={scene.clone()} />;
}

function ImageModel({ url }: { url: string }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    let active = true;
    new THREE.TextureLoader().load(
      url, 
      (loadedTexture) => {
        if (!active) return;
        loadedTexture.colorSpace = THREE.SRGBColorSpace;
        setTexture(loadedTexture);
      },
      undefined,
      (err) => {
        console.error("Failed to load texture for AR Mirror fallback:", err);
      }
    );
    return () => { active = false; };
  }, [url]);

  if (!texture) return null;

  return (
    <mesh>
      <planeGeometry args={[1, 1.5, 10, 10]} />
      <meshStandardMaterial map={texture} transparent side={THREE.DoubleSide} alphaTest={0.1} />
    </mesh>
  );
}

export function ClothingRenderer({ garment, poseResults }: ClothingRendererProps) {
  const meshRef = useRef<THREE.Group>(null);
  const physicsEngine = useRef(new ClothPhysicsEngine());

  // Pre-allocate objects to avoid garbage collection pressure in the useFrame loop
  const previousCenter = useRef(new THREE.Vector3());
  const targetPos = useRef(new THREE.Vector3());
  const movementDelta = useRef(new THREE.Vector3());
  const offsetVector = useRef(new THREE.Vector3());

  useFrame((state, delta) => {
    if (!poseResults || !poseResults.poseLandmarks || !meshRef.current) return;

    const landmarks = poseResults.poseLandmarks;
    
    let targetAngle = 0;
    let baseScale = 1;
    let canTrack = false;

    if (garment.attachmentType === 'upper_body') {
      const leftShoulder = landmarks[11];
      const rightShoulder = landmarks[12];
      const leftHip = landmarks[23];
      const rightHip = landmarks[24];

      if (leftShoulder.visibility! > 0.5 && rightShoulder.visibility! > 0.5 && leftHip.visibility! > 0.5 && rightHip.visibility! > 0.5) {
        canTrack = true;

        // Torso center for initial targetPos
        targetPos.current.set(
          ((leftShoulder.x + rightShoulder.x + leftHip.x + rightHip.x) / 4 - 0.5) * 5,
          -((leftShoulder.y + rightShoulder.y + leftHip.y + rightHip.y) / 4 - 0.5) * 5,
          -((leftShoulder.z + rightShoulder.z + leftHip.z + rightHip.z) / 4) * 5
        );

        targetAngle = Math.atan2(rightShoulder.y - leftShoulder.y, rightShoulder.x - leftShoulder.x);
        
        const dx = rightShoulder.x - leftShoulder.x;
        const dy = rightShoulder.y - leftShoulder.y;
        const shoulderWidth = Math.sqrt(dx * dx + dy * dy);
        
        const torsoDy = ((leftHip.y + rightHip.y) / 2) - ((leftShoulder.y + rightShoulder.y) / 2);
        
        // Base scale derived from shoulder width and torso height
        baseScale = (shoulderWidth * 6 + torsoDy * 3);

        // Refined Torso center anchoring
        targetPos.current.set(
          ((leftShoulder.x + rightShoulder.x) / 2 - 0.5) * 5,
          -((leftShoulder.y + rightShoulder.y + leftHip.y + rightHip.y) / 4 - 0.5) * 5,
          -((leftShoulder.z + rightShoulder.z) / 2) * 5
        );
      }
    } else if (garment.attachmentType === 'lower_body') {
      const leftHip = landmarks[23];
      const rightHip = landmarks[24];
      const leftKnee = landmarks[25];
      const rightKnee = landmarks[26];

      if (leftHip.visibility! > 0.5 && rightHip.visibility! > 0.5) {
        canTrack = true;
        let bottomY = (leftHip.y + rightHip.y) / 2 + 0.2; // default down if knees aren't visible
        
        if (leftKnee.visibility! > 0.5 && rightKnee.visibility! > 0.5) {
           bottomY = (leftKnee.y + rightKnee.y) / 2;
        }

        targetPos.current.set(
          ((leftHip.x + rightHip.x) / 2 - 0.5) * 5,
          -(((leftHip.y + rightHip.y) / 2 + bottomY) / 2 - 0.5) * 5,
          -((leftHip.z + rightHip.z) / 2) * 5
        );

        targetAngle = Math.atan2(rightHip.y - leftHip.y, rightHip.x - leftHip.x);
        
        const dx = rightHip.x - leftHip.x;
        const dy = rightHip.y - leftHip.y;
        const hipWidth = Math.sqrt(dx * dx + dy * dy);
        
        baseScale = hipWidth * 7;

        // Refined Hip center anchoring
        targetPos.current.set(
          ((leftHip.x + rightHip.x) / 2 - 0.5) * 5,
          -((leftHip.y + rightHip.y) / 2 - 0.5) * 5,
          -((leftHip.z + rightHip.z) / 2) * 5
        );
      }
    }

    if (canTrack) {
      // Calculate movement delta using pre-allocated objects
      movementDelta.current.copy(targetPos.current).sub(previousCenter.current);

      // Jitter Compensation: Only move if delta is significant or use strong lerp
      const lerpFactor = movementDelta.current.length() > 0.05 ? 0.3 : 0.15;

      // Update position with offset
      offsetVector.current.fromArray(garment.positionOffset);
      targetPos.current.add(offsetVector.current);
      meshRef.current.position.lerp(targetPos.current, lerpFactor);

      // Update previous center for next frame
      previousCenter.current.copy(targetPos.current).sub(offsetVector.current);
      
      // Precision Rotation
      meshRef.current.rotation.z = THREE.MathUtils.lerp(meshRef.current.rotation.z, -targetAngle, 0.2);
      
      // Precision Scaling
      const scaleLerp = 0.2;
      meshRef.current.scale.set(
        THREE.MathUtils.lerp(meshRef.current.scale.x, baseScale * garment.scale[0], scaleLerp),
        THREE.MathUtils.lerp(meshRef.current.scale.y, baseScale * garment.scale[1], scaleLerp),
        THREE.MathUtils.lerp(meshRef.current.scale.z, baseScale * garment.scale[2], scaleLerp)
      );

      // Vertex-level physics update for realism
      meshRef.current.children.forEach((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.geometry) {
            physicsEngine.current.updateVertices(mesh.geometry, movementDelta.current, delta);
          }
        }
      });
    }
  });

  return (
    <group ref={meshRef}>
      <React.Suspense fallback={null}>
        {garment.modelUrl && garment.modelUrl.length > 0 ? (
          <GLTFModel url={garment.modelUrl} />
        ) : (
          garment.imageUrl ? <ImageModel url={garment.imageUrl} /> : null
        )}
      </React.Suspense>
    </group>
  );
}
