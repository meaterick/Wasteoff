// 실사풍 사람 모델: three.js 예제의 Mixamo 캐릭터(Michelle)에 같은 뼈대의 서기·걷기 동작(Soldier에서 뽑음)을 입힙니다.
// 파일: public/models/people/shopper.glb(모델), moves.glb(동작). 못 불러오면 기존 단순 모델을 그대로 씁니다.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export type Human = { object: THREE.Object3D; setWalking(walking: boolean, fast?: boolean): void; update(dt: number): void };
export type HumanKit = { make(variant: number): Human; dispose(): void };

const HEIGHT = 1.68;

export async function loadHumans(): Promise<HumanKit | null> {
  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const [body, moves] = await Promise.all([loader.loadAsync('/models/people/shopper.glb'), loader.loadAsync('/models/people/moves.glb')]);
    // 위치·크기 트랙은 두 모델의 단위가 달라 빼고, 관절 회전만 옮깁니다.
    const clip = (name: string) => {
      const source = moves.animations.find(item => item.name === name);
      if (!source) return undefined;
      const result = source.clone();
      // 엉덩이(뿌리) 뼈는 두 모델의 기준 방향이 달라 빼고, 팔다리·몸통 회전만 옮깁니다.
      result.tracks = result.tracks.filter(track => track.name.endsWith('.quaternion') && !track.name.startsWith('mixamorigHips.'));
      return result;
    };
    const idle = clip('Idle');
    const walk = clip('Walk');
    const template = body.scene;
    template.traverse(child => {
      const mesh = child as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        mesh.castShadow = false; // 그림자는 한 번 구워 두므로 움직이는 사람은 그림자를 남기지 않게 합니다.
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
      }
    });
    // 머리끝 뼈 높이로 실제 키(약 1.68m)에 맞춥니다.
    template.updateMatrixWorld(true);
    const head = template.getObjectByName('mixamorigHeadTop_End');
    const top = head ? head.getWorldPosition(new THREE.Vector3()).y : 0;
    const base = top > 0 ? HEIGHT / top : 1;
    const resources: { dispose(): void }[] = [];
    template.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      resources.push(mesh.geometry);
      const material = mesh.material as THREE.MeshStandardMaterial;
      resources.push(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) resources.push(value);
    });

    return {
      make(variant: number) {
        const object = cloneSkinned(template);
        const holder = new THREE.Group();
        object.scale.setScalar(base * (0.94 + (variant % 5) * 0.03));
        object.rotation.y = Math.PI; // 모델은 +Z를 보고, 매장 아바타는 -Z가 앞입니다.
        holder.add(object);
        const mixer = new THREE.AnimationMixer(object);
        const idleAction = idle ? mixer.clipAction(idle) : undefined;
        const walkAction = walk ? mixer.clipAction(walk) : undefined;
        idleAction?.play();
        walkAction?.play();
        walkAction?.setEffectiveWeight(0);
        mixer.update((variant * 0.37) % 1);
        let target = 0;
        let weight = 0;
        let speed = 1;
        return {
          object: holder,
          setWalking(walking: boolean, fast = false) { target = walking ? 1 : 0; speed = fast ? 1.6 : 1; },
          update(dt: number) {
            weight += (target - weight) * (1 - Math.exp(-8 * dt));
            idleAction?.setEffectiveWeight(1 - weight);
            walkAction?.setEffectiveWeight(weight);
            if (walkAction) walkAction.timeScale = speed;
            mixer.update(dt);
          },
        };
      },
      dispose() { resources.forEach(resource => resource.dispose()); },
    };
  } catch {
    return null;
  }
}
