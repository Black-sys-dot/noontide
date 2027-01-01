import * as THREE from 'three';
THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();
