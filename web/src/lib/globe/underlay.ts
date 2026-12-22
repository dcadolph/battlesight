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
