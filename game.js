
import * as THREE from 'three';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x83c5e8);
scene.fog = new THREE.Fog(0x9bcde8, 900, 6500);

const camera = new THREE.PerspectiveCamera(
    70, innerWidth / innerHeight, 0.1, 12000
);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
document.getElementById('game').appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xc8eaff, 0x52694b, 2));

const sunlight = new THREE.DirectionalLight(0xffffff, 3);
sunlight.position.set(-500, 1200, 400);
sunlight.castShadow = true;
sunlight.shadow.mapSize.set(2048, 2048);
scene.add(sunlight);

let gameStarted = false;
let paused = false;
let currentCamera = 'external';
let selectedPlane = 'falcon';

let speed = 105;
let throttle = 35;
let altitude = 180;
let gearDown = true;
let checkpointIndex = 0;
let notificationTimer = 0;
let verticalVelocity = 0;

const keys = {};
const clock = new THREE.Clock();
const forward = new THREE.Vector3();

const aircraftSettings = {
    falcon: {
        name: 'F-90 FALCON',
        acceleration: 75,
        maxSpeed: 950,
        handling: 1,
        description: 'Lightweight aircraft with excellent maneuverability.'
    },
    viper: {
        name: 'X-72 VIPER',
        acceleration: 110,
        maxSpeed: 1350,
        handling: 0.8,
        description: 'Fast interceptor designed for high-speed flight.'
    },
    bomber: {
        name: 'B-40 TITAN',
        acceleration: 35,
        maxSpeed: 650,
        handling: 0.45,
        description: 'Large aircraft built for stable long-distance flight.'
    }
};

let settings = aircraftSettings.falcon;
let aircraft = null;
let propellers = [];
const clouds = [];
const checkpointRings = [];

// TERRAIN

function terrainHeight(x, z) {
    return Math.sin(x * 0.0018) * 95 +
        Math.cos(z * 0.0015) * 75 +
        Math.sin((x + z) * 0.0008) * 125 +
        Math.cos(x * 0.0005) * Math.sin(z * 0.0007) * 140;
}

function createTerrain() {
    const geometry = new THREE.PlaneGeometry(9000, 9000, 180, 180);
    geometry.rotateX(-Math.PI / 2);

    const positions = geometry.attributes.position;
    const colors = [];

    const grass = new THREE.Color(0x547a49);
    const rock = new THREE.Color(0x777c78);
    const snow = new THREE.Color(0xdce6ec);

    for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const z = positions.getZ(i);
        const height = terrainHeight(x, z);

        positions.setY(i, height);

        let color = grass.clone();

        if (height > 100) color.lerp(rock, Math.min(1, (height - 100) / 200));
        if (height > 260) color.lerp(snow, Math.min(1, (height - 260) / 180));

        colors.push(color.r, color.g, color.b);
    }

    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    const terrain = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
    );

    terrain.receiveShadow = true;
    terrain.position.y = -30;
    scene.add(terrain);
}

createTerrain();

// OCEAN

const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(20000, 20000),
    new THREE.MeshStandardMaterial({
        color: 0x176b9a,
        roughness: 0.32,
        metalness: 0.15
    })
);

ocean.rotation.x = -Math.PI / 2;
ocean.position.y = -125;
scene.add(ocean);

// RUNWAY

function createRunway() {
    const runway = new THREE.Group();

    const asphalt = new THREE.Mesh(
        new THREE.BoxGeometry(100, 1, 1300),
        new THREE.MeshStandardMaterial({ color: 0x30383e, roughness: 0.95 })
    );

    asphalt.position.set(0, 2, 750);
    runway.add(asphalt);

    const lineMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });

    for (let z = 150; z < 1300; z += 80) {
        const line = new THREE.Mesh(
            new THREE.BoxGeometry(2, 0.3, 35),
            lineMaterial
        );
        line.position.set(0, 2.7, z);
        runway.add(line);
    }

    for (const x of [-47, 47]) {
        const edge = new THREE.Mesh(
            new THREE.BoxGeometry(2, 0.4, 1300),
            lineMaterial
        );
        edge.position.set(x, 2.6, 750);
        runway.add(edge);
    }

    scene.add(runway);
}

createRunway();

// CLOUDS

function createCloud(x, y, z, scale = 1) {
    const group = new THREE.Group();

    const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 1,
        transparent: true,
        opacity: 0.86
    });

    for (let i = 0; i < 9; i++) {
        const puff = new THREE.Mesh(
            new THREE.SphereGeometry(25 + Math.random() * 35, 12, 10),
            material
        );

        puff.position.set(
            (Math.random() - 0.5) * 100,
            Math.random() * 20,
            (Math.random() - 0.5) * 75
        );

        puff.scale.set(1.4, 0.7, 1);
        group.add(puff);
    }

    group.position.set(x, y, z);
    group.scale.setScalar(scale);
    scene.add(group);
    clouds.push(group);
}

for (let i = 0; i < 95; i++) {
    createCloud(
        (Math.random() - 0.5) * 8000,
        300 + Math.random() * 900,
        (Math.random() - 0.5) * 8000,
        0.7 + Math.random() * 1.5
    );
}

// AIRCRAFT

function makeMaterial(color, metalness = 0.35) {
    return new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.48 });
}

function addPart(group, geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
}

function createAircraft(type) {
    const group = new THREE.Group();
    propellers = [];

    const fighter = type !== 'bomber';

    const bodyMaterial = makeMaterial(
        type === 'falcon' ? 0x71808b :
        type === 'viper' ? 0x596c7c : 0x7d817d,
        0.65
    );

    const darkMaterial = makeMaterial(0x263744);

    const glassMaterial = new THREE.MeshPhysicalMaterial({
        color: 0x173f57,
        metalness: 0.65,
        roughness: 0.15,
        transparent: true,
        opacity: 0.85
    });

    addPart(
        group,
        new THREE.CylinderGeometry(
            fighter ? 2.1 : 4.5,
            fighter ? 2.5 : 5,
            fighter ? 24 : 34,
            12
        ),
        bodyMaterial, 0, 0, 0, Math.PI / 2
    );

    addPart(
        group,
        new THREE.ConeGeometry(fighter ? 2.1 : 4.5, 12, 12),
        bodyMaterial, 0, 0, -18, -Math.PI / 2
    );

    const cockpit = addPart(
        group,
        new THREE.SphereGeometry(fighter ? 2.5 : 3.8, 16, 12),
        glassMaterial, 0, fighter ? 2.3 : 4.3, -4
    );

    cockpit.scale.set(0.8, 0.65, 1.8);

    if (fighter) {
        const wing = addPart(
            group,
            new THREE.BoxGeometry(34, 0.8, 12),
            bodyMaterial, 0, -0.3, 2, 0, -0.12, 0
        );
        wing.scale.set(1, 1, 0.7);
    } else {
        addPart(
            group,
            new THREE.BoxGeometry(70, 1.1, 14),
            bodyMaterial, 0, 0, 2
        );

        for (const x of [-21, -8, 8, 21]) {
            addPart(
                group,
                new THREE.CylinderGeometry(1.8, 2.1, 12, 12),
                darkMaterial, x, -2, 2, Math.PI / 2
            );
        }
    }

    addPart(
        group,
        new THREE.BoxGeometry(fighter ? 16 : 27, 0.7, 5),
        bodyMaterial, 0, 1, 13
    );

    addPart(
        group,
        new THREE.BoxGeometry(1, fighter ? 8 : 11, 7),
        bodyMaterial, 0, fighter ? 4 : 5.5, 12
    );

    const engineCount = fighter ? 2 : 4;

    for (let i = 0; i < engineCount; i++) {
        const x = fighter ? (i === 0 ? -2 : 2) : -21 + i * 14;

        addPart(
            group,
            new THREE.CylinderGeometry(1.5, 1.8, 6, 12),
            darkMaterial, x, 0, 17, Math.PI / 2
        );

        const glow = addPart(
            group,
            new THREE.SphereGeometry(0.9, 10, 10),
            new THREE.MeshBasicMaterial({ color: 0x42caff }),
            x, 0, 20
        );

        glow.scale.set(0.7, 0.7, 1.5);
        propellers.push(glow);
    }

    const gear = new THREE.Group();
    gear.name = 'landingGear';

    for (const x of [-4, 4]) {
        addPart(
            gear,
            new THREE.CylinderGeometry(0.18, 0.18, 4),
            darkMaterial, x, -3, 2
        );

        addPart(
            gear,
            new THREE.CylinderGeometry(1, 1, 0.7, 16),
            darkMaterial, x, -5, 2, 0, 0, Math.PI / 2
        );
    }

    group.add(gear);
    group.userData.gear = gear;

    return group;
}

function spawnAircraft() {
    if (aircraft) scene.remove(aircraft);

    settings = aircraftSettings[selectedPlane];
    aircraft = createAircraft(selectedPlane);

    aircraft.position.set(0, 180, 600);
    aircraft.rotation.set(0, 0, 0);

    scene.add(aircraft);

    gearDown = true;
    speed = 105;
    throttle = 35;

    updateGear();
}

function updateGear() {
    if (!aircraft) return;

    aircraft.userData.gear.visible = gearDown;

    document.getElementById('gearStatus').textContent =
        gearDown ? 'DOWN' : 'UP';
}

// NAVIGATION CHECKPOINTS

const checkpointPositions = [
    new THREE.Vector3(0, 240, -800),
    new THREE.Vector3(550, 400, -1800),
    new THREE.Vector3(-650, 520, -3000),
    new THREE.Vector3(0, 300, -4300),
    new THREE.Vector3(0, 230, -5500)
];

function createCheckpoints() {
    checkpointPositions.forEach((position, index) => {
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(42, 2.5, 12, 48),
            new THREE.MeshBasicMaterial({
                color: index === 0 ? 0x00ff99 : 0x45bfff
            })
        );

        ring.position.copy(position);
        scene.add(ring);
        checkpointRings.push(ring);
    });
}

createCheckpoints();

function updateCheckpoints(delta) {
    checkpointRings.forEach((ring, index) => {
        ring.rotation.z += delta * 0.6;
        ring.rotation.y += delta * 0.25;
        ring.material.color.set(
            index === checkpointIndex ? 0x00ff99 : 0x45bfff
        );
    });

    if (checkpointIndex >= checkpointPositions.length) return;

    const target = checkpointPositions[checkpointIndex];

    if (aircraft.position.distanceTo(target) < 65) {
        checkpointIndex++;

        if (checkpointIndex >= checkpointPositions.length) {
            completeMission();
        } else {
            notify('CHECKPOINT REACHED');
        }
    }

    document.getElementById('checkpointText').textContent =
        `CHECKPOINT ${Math.min(checkpointIndex + 1, 5)} / 5`;
}

// FLIGHT PHYSICS

function updatePhysics(delta) {
    if (!aircraft) return;

    const handling = settings.handling;

    const pitch = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
    const roll = (keys['KeyA'] ? 1 : 0) - (keys['KeyD'] ? 1 : 0);
    const yaw = (keys['KeyQ'] ? 1 : 0) - (keys['KeyE'] ? 1 : 0);

    if (keys['ShiftLeft'] || keys['ShiftRight']) throttle += 30 * delta;
    if (keys['ControlLeft'] || keys['ControlRight']) throttle -= 30 * delta;

    throttle = THREE.MathUtils.clamp(throttle, 0, 100);

    const targetSpeed = settings.maxSpeed * throttle / 100;

    speed = THREE.MathUtils.damp(
        speed,
        targetSpeed,
        0.6,
        delta
    );

    aircraft.rotateX(pitch * handling * 0.8 * delta);
    aircraft.rotateZ(roll * handling * 1.15 * delta);
    aircraft.rotateY(yaw * handling * 0.65 * delta);

    if (!roll && !yaw) {
        aircraft.rotation.z = THREE.MathUtils.damp(
            aircraft.rotation.z, 0, 0.12, delta
        );
    }

    aircraft.getWorldDirection(forward);

    const lift = Math.max(0, (speed - 100) * 0.025);
    const gravity = speed < 110 ? -45 : -18;

    verticalVelocity += (forward.y * speed + lift + gravity) * delta;
    verticalVelocity *= Math.pow(0.985, delta * 60);

    aircraft.position.addScaledVector(forward, speed * delta);
    aircraft.position.y += verticalVelocity * delta;

    const ground = Math.max(
        -120,
        terrainHeight(aircraft.position.x, aircraft.position.z) - 20
    );

    if (aircraft.position.y < ground + 5) {
        aircraft.position.y = ground + 5;
        verticalVelocity = Math.max(0, verticalVelocity);
        if (speed > 100) speed *= 0.97;
    }

    altitude = Math.max(0, aircraft.position.y);

    propellers.forEach(glow => {
        glow.scale.z = 0.7 + throttle / 100 * 2;
    });

    aircraft.userData.gear.rotation.z = gearDown ? 0 : 0.6;

    updateCheckpoints(delta);
}

// CAMERA

const cameraTarget = new THREE.Vector3();

function updateCamera(delta) {
    if (!aircraft) return;

    const offset = currentCamera === 'external'
        ? new THREE.Vector3(0, 9, 30)
        : new THREE.Vector3(0, 3.2, -2);

    offset.applyQuaternion(aircraft.quaternion);
    cameraTarget.copy(aircraft.position).add(offset);

    camera.position.lerp(
        cameraTarget,
        1 - Math.exp(-4 * delta)
    );

    const look = aircraft.position.clone();

    if (currentCamera === 'external') {
        look.addScaledVector(forward, 45);
    } else {
        const cockpitLook = new THREE.Vector3(0, 0, -100);
        cockpitLook.applyQuaternion(aircraft.quaternion);
        look.add(cockpitLook);
    }

    camera.lookAt(look);
}

// HUD

function updateHUD() {
    if (!aircraft) return;

    const heading = (
        THREE.MathUtils.radToDeg(aircraft.rotation.y) + 360
    ) % 360;

    document.getElementById('speed').textContent = Math.round(speed);
    document.getElementById('altitude').textContent = Math.round(altitude);
    document.getElementById('heading').textContent =
        Math.round(heading).toString().padStart(3, '0');

    document.getElementById('throttleBar').style.width = throttle + '%';
    document.getElementById('throttleText').textContent =
        Math.round(throttle) + '%';

    let status = 'CRUISING';

    if (speed < 110) status = 'LOW SPEED';
    if (speed > 900) status = 'HIGH SPEED';
    if (gearDown && speed > 250) status = 'GEAR EXTENDED';

    document.getElementById('status').textContent = status;
}

// NOTIFICATIONS

function notify(message) {
    document.getElementById('notification').textContent = message;
    notificationTimer = 2.5;
}

function updateNotification(delta) {
    notificationTimer -= delta;

    if (notificationTimer <= 0) {
        document.getElementById('notification').textContent = '';
    }
}

// COMPLETION

function completeMission() {
    gameStarted = false;
    document.getElementById('completionScreen').classList.remove('hidden');
    document.getElementById('hud').classList.add('hidden');
}

// MENU

document.querySelectorAll('.aircraft').forEach(button => {
    button.addEventListener('click', () => {
        document.querySelectorAll('.aircraft').forEach(item =>
            item.classList.remove('selected')
        );

        button.classList.add('selected');
        selectedPlane = button.dataset.plane;

        document.getElementById('planeDescription').textContent =
            aircraftSettings[selectedPlane].description;
    });
});

function startGame() {
    document.getElementById('menu').classList.add('hidden');
    document.getElementById('pauseScreen').classList.add('hidden');
    document.getElementById('completionScreen').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');

    gameStarted = true;
    paused = false;
    checkpointIndex = 0;
    verticalVelocity = 0;

    spawnAircraft();
    notify('FLIGHT SYSTEMS ONLINE');
}

document.getElementById('startButton').addEventListener('click', startGame);
document.getElementById('restartButton').addEventListener('click', startGame);

function returnToMenu() {
    gameStarted = false;
    paused = false;

    document.getElementById('hud').classList.add('hidden');
    document.getElementById('pauseScreen').classList.add('hidden');
    document.getElementById('completionScreen').classList.add('hidden');
    document.getElementById('menu').classList.remove('hidden');
}

document.getElementById('menuButton').addEventListener('click', returnToMenu);
document.getElementById('completionMenuButton').addEventListener('click', returnToMenu);

// PAUSE

function togglePause() {
    if (!gameStarted && !paused) return;

    paused = !paused;

    document.getElementById('pauseScreen')
        .classList.toggle('hidden', !paused);
}

document.getElementById('pauseButton').addEventListener('click', togglePause);
document.getElementById('resumeButton').addEventListener('click', togglePause);

// CAMERA SWITCH

document.getElementById('cameraButton').addEventListener('click', () => {
    currentCamera = currentCamera === 'external' ? 'cockpit' : 'external';

    document.getElementById('cameraButton').textContent =
        'CAMERA: ' + currentCamera.toUpperCase();
});

// KEYBOARD

window.addEventListener('keydown', event => {
    keys[event.code] = true;

    if (event.code === 'Escape') togglePause();

    if (event.code === 'KeyG' && gameStarted && !paused) {
        gearDown = !gearDown;
        updateGear();
        notify(gearDown ? 'LANDING GEAR DOWN' : 'LANDING GEAR UP');
    }

    if (event.code === 'KeyC' && gameStarted && !paused) {
        document.getElementById('cameraButton').click();
    }

    if (event.code === 'KeyR' && gameStarted && !paused) {
        aircraft.position.set(0, 180, 600);
        aircraft.rotation.set(0, 0, 0);
        verticalVelocity = 0;
        speed = 105;
        notify('AIRCRAFT RESET');
    }
});

window.addEventListener('keyup', event => {
    keys[event.code] = false;
});

// FULLSCREEN

document.getElementById('fullscreenButton').addEventListener('click', () => {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.();
    } else {
        document.exitFullscreen?.();
    }
});

// ANIMATION

function animate() {
    requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.04);

    if (gameStarted && !paused) {
        updatePhysics(delta);
        updateCamera(delta);
        updateHUD();
        updateNotification(delta);

        clouds.forEach(cloud => {
            cloud.position.x += delta * 1.5;

            if (cloud.position.x > 5000) cloud.position.x = -5000;
        });
    }

    renderer.render(scene, camera);
}

// RESIZE

window.addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(innerWidth, innerHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
});

// INITIALIZE

spawnAircraft();
animate();
