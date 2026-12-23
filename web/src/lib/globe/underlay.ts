// The sphere that carries the whole-earth picture under the globe's tiles.
import * as THREE from 'three';

// underlayGeometry returns a sphere whose picture lines up with the tiles:
// longitude 0 on +z and 90 E on +x. A stock three.js sphere puts longitude 0
// on +x. The turn is in the vertices and not on the mesh, because the tile
// shader reads longitude from a vertex's own position, so a turned mesh would
// show every city's lights 90 degrees from the city.
export function underlayGeometry(radius: number): THREE.SphereGeometry {
  const geometry = new THREE.SphereGeometry(radius, 128, 64);
  geometry.rotateY(-Math.PI / 2);
  return geometry;
}

// drawUnderlayFirst makes the underlay lose to every tile at any distance. The
// two surfaces are about a thousandth of the globe's radius apart in the middle
// of a tile's facets, which is less than the depth buffer can tell apart when
// the whole globe is small, as on a phone, and the underlay then showed through
// in dots and stripes. Drawn before the tiles and leaving no depth behind, it
// only shows where no tile is. The engine's black back layer is drawn before
// it, or it would paint the underlay over.
export function drawUnderlayFirst(underlay: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, engine: THREE.Object3D): void {
  underlay.material.depthWrite = false;
  underlay.renderOrder = -1;
  for (const obj of engine.children) {
    const material = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
    if (material?.isMeshBasicMaterial) obj.renderOrder = -2;
  }
}
