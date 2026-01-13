// ==================== Navigation System ==================== //

class NavigationSystem {
    constructor() {
        this.canvas = document.getElementById('navigationChart');
        this.ctx = this.canvas.getContext('2d');

        // Set canvas size
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());

        // Vessel state
        this.vessel = {
            lat: 40.0,
            lon: -74.0,
            heading: 45,
            speed: 0,
            bearing: 0
        };

        // Chart state
        this.chart = {
            zoom: 1.0,
            panX: 0,
            panY: 0,
            minZoom: 0.5,
            maxZoom: 5.0,
            pixelsPerDegree: 40
        };

        // Route management
        this.waypoints = [];
        this.routeLegs = [];
        this.currentWaypointIndex = 0;
        this.addingWaypoints = false;

        // Obstacle management
        this.obstacles = [];
        this.addingObstacle = false;
        this.currentObstacleId = 0;
        this.currentObstacleWaypoints = [];

        // Simulation state
        this.simulation = {
            running: false,
            paused: false,
            speed: 0, // knots
            targetSpeed: 15,
            lastUpdateTime: 0
        };

        // Display modes
        this.orientationMode = 'northUp'; // 'northUp' or 'headingUp'

        // Target vessels
        this.targets = [];
        this.threats = []; // Sorted by threat level
        this.dangerZoneDistance = 2; // nm - distance considered dangerous
        this.warningZoneDistance = 5; // nm - distance to issue warning

        // Initialize UI
        this.initializeUI();
        this.initializeCanvasEvents();

        // Center view on vessel initially
        this.centerOnVessel();

        // Start animation loop
        this.animate();
    }

    // ==================== UI Initialization ====================

    initializeUI() {
        // Orientation mode selector
        document.getElementById('orientationMode').addEventListener('change', (e) => {
            this.orientationMode = e.target.value;
        });

        // Simulation controls
        document.getElementById('startBtn').addEventListener('click', () => this.startSimulation());
        document.getElementById('pauseBtn').addEventListener('click', () => this.pauseSimulation());
        document.getElementById('resetBtn').addEventListener('click', () => this.resetSimulation());

        // Route controls
        document.getElementById('addWaypointBtn').addEventListener('click', () => this.toggleWaypointMode());
        document.getElementById('clearRouteBtn').addEventListener('click', () => this.clearRoute());

        // Obstacle controls
        document.getElementById('addObstacleBtn').addEventListener('click', () => this.toggleObstacleMode());
        document.getElementById('clearObstaclesBtn').addEventListener('click', () => this.clearAllObstacles());

        // Chart controls
        document.getElementById('zoomInBtn').addEventListener('click', () => this.zoomChart(1.2));
        document.getElementById('zoomOutBtn').addEventListener('click', () => this.zoomChart(0.8));
        document.getElementById('fitBtn').addEventListener('click', () => this.fitChart());

        // Speed slider
        document.getElementById('speedSlider').addEventListener('input', (e) => {
            this.simulation.targetSpeed = parseFloat(e.target.value);
            document.getElementById('speedValue').textContent = `${e.target.value} knots`;
        });

        // Generate initial targets
        this.generateTargets();

        // Initial UI update
        this.updateInfoPanel();
    }

    initializeCanvasEvents() {
        let isDragging = false;
        let dragStartX = 0;
        let dragStartY = 0;

        // Mouse down
        this.canvas.addEventListener('mousedown', (e) => {
            const rect = this.canvas.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;

            if (this.addingWaypoints) {
                // Add waypoint at click location
                this.addWaypoint(x, y);
            } else if (this.addingObstacle) {
                // Add obstacle waypoint at click location
                this.addObstacleWaypoint(x, y);
            } else {
                // Start panning
                isDragging = true;
                dragStartX = x;
                dragStartY = y;
            }
        });

        // Mouse move
        document.addEventListener('mousemove', (e) => {
            if (isDragging) {
                const rect = this.canvas.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const y = e.clientY - rect.top;
                const deltaX = x - dragStartX;
                const deltaY = y - dragStartY;

                this.chart.panX += deltaX;
                this.chart.panY += deltaY;

                dragStartX = x;
                dragStartY = y;
            }
        });

        // Mouse up
        document.addEventListener('mouseup', () => {
            isDragging = false;
        });

        // Mouse wheel for zoom
        this.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
            this.zoomChart(zoomFactor);
        });

        // Right-click to remove waypoint
        this.canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (this.addingWaypoints) {
                const rect = this.canvas.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const y = e.clientY - rect.top;
                this.removeNearestWaypoint(x, y);
            }
        });
    }

    // ==================== Target Management ====================

    generateTargets() {
        // Create multiple target vessels around the own vessel
        const targetCount = 8;
        const baseDistance = 3; // nm

        for (let i = 0; i < targetCount; i++) {
            const angle = (i / targetCount) * 2 * Math.PI;
            const distance = baseDistance + Math.random() * 2;
            const latOffset = Math.cos(angle) * (distance / 60);
            const lonOffset = Math.sin(angle) * (distance / 60) / Math.cos((this.vessel.lat * Math.PI) / 180);

            const target = {
                id: i,
                name: `TGT-${i + 1}`,
                lat: this.vessel.lat + latOffset,
                lon: this.vessel.lon + lonOffset,
                heading: Math.random() * 360,
                speed: 2 + Math.random() * 12, // 2-14 knots
                bearing: 0,
                distance: 0,
                threatLevel: 'GREEN' // GREEN, YELLOW, RED
            };

            this.targets.push(target);
        }
    }

    updateTargetPositions(deltaTime) {
        // Update each target's position
        this.targets.forEach(target => {
            const speedDegreesPerSecond = (target.speed / 3600);
            const latChange = Math.cos((target.heading * Math.PI) / 180) * speedDegreesPerSecond * (deltaTime / 1000);
            const lonChange = Math.sin((target.heading * Math.PI) / 180) * speedDegreesPerSecond * (deltaTime / 1000) / Math.cos((target.lat * Math.PI) / 180);

            target.lat += latChange;
            target.lon += lonChange;

            // Randomly change heading occasionally
            if (Math.random() < 0.001) {
                target.heading = (target.heading + (Math.random() - 0.5) * 60 + 360) % 360;
            }

            // Calculate relative motion
            this.calculateRelativeMotion(target);
        });

        // Update obstacle positions
        this.updateObstaclePositions(deltaTime);

        // Analyze threats
        this.analyzeThreatLevel();
    }

    calculateRelativeMotion(target) {
        // Calculate distance to target
        target.distance = this.calculateDistance(
            this.vessel.lat,
            this.vessel.lon,
            target.lat,
            target.lon
        );

        // Calculate bearing to target
        const { bearing } = this.calculateBearingAndDistance(
            this.vessel.lat,
            this.vessel.lon,
            target.lat,
            target.lon
        );
        target.bearing = bearing;

        // Calculate closest point of approach (CPA) and time to CPA (TCPA)
        const cpaResult = this.calculateCPA(target);
        target.cpa = cpaResult.cpa;
        target.tcpa = cpaResult.tcpa;
    }

    calculateCPA(target) {
        // Vectors for own vessel and target
        const ownVx = Math.cos((this.vessel.heading * Math.PI) / 180) * this.simulation.speed;
        const ownVy = Math.sin((this.vessel.heading * Math.PI) / 180) * this.simulation.speed;

        const targetVx = Math.cos((target.heading * Math.PI) / 180) * target.speed;
        const targetVy = Math.sin((target.heading * Math.PI) / 180) * target.speed;

        // Relative velocity
        const relVx = targetVx - ownVx;
        const relVy = targetVy - ownVy;
        const relSpeed = Math.sqrt(relVx * relVx + relVy * relVy);

        // Distance in degrees
        const dx = (target.lon - this.vessel.lon) * Math.cos((this.vessel.lat * Math.PI) / 180) * 60;
        const dy = (target.lat - this.vessel.lat) * 60;
        const distance = Math.sqrt(dx * dx + dy * dy);

        // Time to closest point of approach (in hours)
        let tcpa = 0;
        let cpa = distance;

        if (relSpeed > 0.1) {
            // Calculate dot product to find time to CPA
            const dotProduct = -(dx * relVx + dy * relVy);
            tcpa = Math.max(0, dotProduct / (relSpeed * relSpeed));

            // Calculate distance at CPA
            const cpax = dx + relVx * tcpa;
            const cpay = dy + relVy * tcpa;
            cpa = Math.sqrt(cpax * cpax + cpay * cpay);
        }

        return { cpa, tcpa: tcpa * 60 }; // tcpa in minutes
    }

    analyzeThreatLevel() {
        this.threats = [];

        // Analyze targets
        this.targets.forEach(target => {
            let threatLevel = 'GREEN';

            // Threat assessment based on distance and CPA
            if (target.distance < this.dangerZoneDistance) {
                if (target.cpa < 0.5) {
                    // Imminent collision
                    threatLevel = 'RED';
                } else if (target.cpa < 1.0) {
                    threatLevel = 'YELLOW';
                } else {
                    threatLevel = 'YELLOW';
                }
            } else if (target.distance < this.warningZoneDistance) {
                if (target.cpa < 0.5) {
                    threatLevel = 'RED';
                } else if (target.cpa < 1.5) {
                    threatLevel = 'YELLOW';
                }
            }

            target.threatLevel = threatLevel;

            // Add to threat list if not green
            if (threatLevel !== 'GREEN') {
                this.threats.push({
                    target: target,
                    level: threatLevel,
                    distance: target.distance,
                    cpa: target.cpa,
                    tcpa: target.tcpa
                });
            }
        });

        // Analyze obstacles
        this.obstacles.forEach(obs => {
            let threatLevel = 'GREEN';

            // Threat assessment based on distance and CPA
            if (obs.distance < this.dangerZoneDistance) {
                if (obs.cpa < 0.5) {
                    threatLevel = 'RED';
                } else if (obs.cpa < 1.0) {
                    threatLevel = 'YELLOW';
                } else {
                    threatLevel = 'YELLOW';
                }
            } else if (obs.distance < this.warningZoneDistance) {
                if (obs.cpa < 0.5) {
                    threatLevel = 'RED';
                } else if (obs.cpa < 1.5) {
                    threatLevel = 'YELLOW';
                }
            }

            obs.threatLevel = threatLevel;

            // Add to threat list if not green
            if (threatLevel !== 'GREEN') {
                this.threats.push({
                    target: obs,
                    level: threatLevel,
                    distance: obs.distance,
                    cpa: obs.cpa,
                    tcpa: obs.tcpa
                });
            }
        });

        // Sort threats by severity (RED first, then by distance)
        this.threats.sort((a, b) => {
            if (a.level === 'RED' && b.level !== 'RED') return -1;
            if (a.level !== 'RED' && b.level === 'RED') return 1;
            return a.distance - b.distance;
        });

    }


    resizeCanvas() {
        const container = this.canvas.parentElement;
        this.canvas.width = container.clientWidth;
        this.canvas.height = container.clientHeight;
    }

    zoomChart(factor) {
        const newZoom = this.chart.zoom * factor;
        this.chart.zoom = Math.max(
            this.chart.minZoom,
            Math.min(newZoom, this.chart.maxZoom)
        );
    }

    fitChart() {
        if (this.waypoints.length === 0) {
            // Default view - center on vessel
            this.centerOnVessel();
            return;
        }

        // Calculate bounds
        let minLat = this.vessel.lat, maxLat = this.vessel.lat;
        let minLon = this.vessel.lon, maxLon = this.vessel.lon;

        this.waypoints.forEach(wp => {
            minLat = Math.min(minLat, wp.lat);
            maxLat = Math.max(maxLat, wp.lat);
            minLon = Math.min(minLon, wp.lon);
            maxLon = Math.max(maxLon, wp.lon);
        });

        const latRange = maxLat - minLat;
        const lonRange = maxLon - minLon;

        // Add padding
        const padding = 1.2;
        const requiredZoom = Math.min(
            (this.canvas.width / (lonRange * this.chart.pixelsPerDegree * padding)),
            (this.canvas.height / (latRange * this.chart.pixelsPerDegree * padding))
        );

        this.chart.zoom = Math.max(this.chart.minZoom, Math.min(requiredZoom, this.chart.maxZoom));
        this.chart.panX = this.canvas.width / 2;
        this.chart.panY = this.canvas.height / 2;
    }

    centerOnVessel() {
        // Center the view on the vessel
        this.chart.zoom = 1.5;
        this.chart.panX = 0;
        this.chart.panY = 0;
    }

    // ==================== Coordinate Conversion ====================

    latLonToCanvas(lat, lon) {
        // Convert geographic coordinates to canvas coordinates
        // Reverse the transformation - treat the center as origin
        const relLat = lat - this.vessel.lat;
        const relLon = lon - this.vessel.lon;

        const x = relLon * this.chart.pixelsPerDegree * this.chart.zoom;
        const y = -relLat * this.chart.pixelsPerDegree * this.chart.zoom;

        return {
            x: this.canvas.width / 2 + x + this.chart.panX,
            y: this.canvas.height / 2 + y + this.chart.panY
        };
    }

    canvasToLatLon(x, y) {
        const centerX = this.canvas.width / 2;
        const centerY = this.canvas.height / 2;

        const relLon = (x - centerX - this.chart.panX) / (this.chart.pixelsPerDegree * this.chart.zoom);
        const relLat = -(y - centerY - this.chart.panY) / (this.chart.pixelsPerDegree * this.chart.zoom);

        const lon = this.vessel.lon + relLon;
        const lat = this.vessel.lat + relLat;

        return { lat, lon };
    }

    // ==================== Obstacle Management ====================

    toggleObstacleMode() {
        this.addingObstacle = !this.addingObstacle;
        const btn = document.getElementById('addObstacleBtn');
        
        if (this.addingObstacle) {
            btn.classList.add('active');
            btn.textContent = '✓ Creating Obstacle Path';
            this.currentObstacleWaypoints = [];
        } else {
            btn.classList.remove('active');
            btn.textContent = 'Add Obstacle';
            
            // Create obstacle if it has at least 2 waypoints
            if (this.currentObstacleWaypoints.length >= 2) {
                this.createObstacle(this.currentObstacleWaypoints);
                this.currentObstacleWaypoints = [];
            }
        }
    }

    addObstacleWaypoint(canvasX, canvasY) {
        const { lat, lon } = this.canvasToLatLon(canvasX, canvasY);
        const waypoint = {
            lat: parseFloat(lat.toFixed(4)),
            lon: parseFloat(lon.toFixed(4))
        };

        this.currentObstacleWaypoints.push(waypoint);
    }

    createObstacle(waypoints) {
        if (waypoints.length < 2) return;

        const obstacle = {
            id: this.currentObstacleId++,
            name: `OBS-${this.currentObstacleId}`,
            waypoints: waypoints,
            currentWaypointIndex: 0,
            lat: waypoints[0].lat,
            lon: waypoints[0].lon,
            heading: 0,
            speed: 8, // knots
            bearing: 0,
            distance: 0,
            threatLevel: 'GREEN'
        };

        this.obstacles.push(obstacle);
        this.updateObstaclesList();
    }

    updateObstaclesList() {
        const listDiv = document.getElementById('obstacleList');
        listDiv.innerHTML = '';

        if (this.obstacles.length === 0) {
            listDiv.innerHTML = '<div style="color: #909090; padding: 10px; text-align: center;">No obstacles</div>';
            return;
        }

        this.obstacles.forEach((obs, index) => {
            const div = document.createElement('div');
            div.className = 'obstacle-item';
            div.innerHTML = `
                <span>${obs.name}: ${obs.lat.toFixed(4)}°, ${obs.lon.toFixed(4)}°</span>
                <button onclick="navigationSystem.removeObstacle(${index})">×</button>
            `;
            listDiv.appendChild(div);
        });
    }

    removeObstacle(index) {
        this.obstacles.splice(index, 1);
        this.updateObstaclesList();
    }

    clearAllObstacles() {
        this.obstacles = [];
        this.currentObstacleWaypoints = [];
        this.updateObstaclesList();
    }

    updateObstaclePositions(deltaTime) {
        this.obstacles.forEach(obs => {
            if (obs.currentWaypointIndex >= obs.waypoints.length - 1) {
                return; // Obstacle reached destination
            }

            const nextWp = obs.waypoints[obs.currentWaypointIndex + 1];

            // Calculate bearing and distance
            const { bearing, distance } = this.calculateBearingAndDistance(
                obs.lat,
                obs.lon,
                nextWp.lat,
                nextWp.lon
            );

            obs.bearing = bearing;
            obs.heading = bearing;

            // Move obstacle
            const speedDegreesPerSecond = (obs.speed / 3600);
            const latChange = Math.cos((bearing * Math.PI) / 180) * speedDegreesPerSecond * (deltaTime / 1000);
            const lonChange = Math.sin((bearing * Math.PI) / 180) * speedDegreesPerSecond * (deltaTime / 1000) / Math.cos((obs.lat * Math.PI) / 180);

            obs.lat += latChange;
            obs.lon += lonChange;

            // Check if reached waypoint
            const distToNext = this.calculateDistance(
                obs.lat,
                obs.lon,
                nextWp.lat,
                nextWp.lon
            );

            if (distToNext < 0.01) {
                obs.currentWaypointIndex++;
            }

            // Calculate relative motion
            this.calculateRelativeMotion(obs);
        });
    }

    // ==================== Waypoint Management ====================

    toggleWaypointMode() {
        this.addingWaypoints = !this.addingWaypoints;
        const btn = document.getElementById('addWaypointBtn');
        btn.classList.toggle('active', this.addingWaypoints);
        btn.textContent = this.addingWaypoints ? '✓ Adding Waypoints' : 'Add Waypoint';
    }

    addWaypoint(canvasX, canvasY) {
        const { lat, lon } = this.canvasToLatLon(canvasX, canvasY);
        const waypoint = {
            id: this.waypoints.length,
            lat: parseFloat(lat.toFixed(4)),
            lon: parseFloat(lon.toFixed(4)),
            name: `WP-${this.waypoints.length + 1}`
        };

        this.waypoints.push(waypoint);
        this.updateRouteLegsList();

        if (this.waypoints.length > 1) {
            this.updateRouteLegs();
        }
    }

    removeNearestWaypoint(canvasX, canvasY) {
        let nearestIndex = -1;
        let minDistance = 15; // pixels

        this.waypoints.forEach((wp, index) => {
            const pos = this.latLonToCanvas(wp.lat, wp.lon);
            const dist = Math.sqrt((pos.x - canvasX) ** 2 + (pos.y - canvasY) ** 2);

            if (dist < minDistance) {
                minDistance = dist;
                nearestIndex = index;
            }
        });

        if (nearestIndex !== -1) {
            this.waypoints.splice(nearestIndex, 1);
            if (this.currentWaypointIndex >= this.waypoints.length) {
                this.currentWaypointIndex = Math.max(0, this.waypoints.length - 1);
            }
            this.updateRouteLegsList();
            this.updateRouteLegs();
        }
    }

    clearRoute() {
        this.waypoints = [];
        this.routeLegs = [];
        this.currentWaypointIndex = 0;
        this.updateRouteLegsList();
    }

    updateRouteLegs() {
        this.routeLegs = [];
        for (let i = 0; i < this.waypoints.length - 1; i++) {
            const leg = {
                from: this.waypoints[i],
                to: this.waypoints[i + 1],
                index: i
            };
            this.routeLegs.push(leg);
        }
    }

    updateRouteLegsList() {
        const listDiv = document.getElementById('waypointList');
        listDiv.innerHTML = '';

        if (this.waypoints.length === 0) {
            listDiv.innerHTML = '<div style="color: #909090; padding: 10px; text-align: center;">No waypoints</div>';
            return;
        }

        this.waypoints.forEach((wp, index) => {
            const div = document.createElement('div');
            div.className = 'waypoint-item' + (index === this.currentWaypointIndex ? ' active' : '');
            div.innerHTML = `
                <span>${wp.name}: ${wp.lat.toFixed(4)}°, ${wp.lon.toFixed(4)}°</span>
                <button onclick="navigationSystem.removeWaypointByIndex(${index})">×</button>
            `;
            listDiv.appendChild(div);
        });
    }

    removeWaypointByIndex(index) {
        this.waypoints.splice(index, 1);
        if (this.currentWaypointIndex >= this.waypoints.length) {
            this.currentWaypointIndex = Math.max(0, this.waypoints.length - 1);
        }
        this.updateRouteLegsList();
        this.updateRouteLegs();
    }

    // ==================== Simulation Control ====================

    startSimulation() {
        if (this.waypoints.length < 2) {
            alert('Please add at least 2 waypoints to start simulation.');
            return;
        }
        this.simulation.running = true;
        this.simulation.paused = false;
        this.simulation.lastUpdateTime = performance.now();
        this.currentWaypointIndex = 0;
        this.updateSimulationStatus();
    }

    pauseSimulation() {
        this.simulation.paused = !this.simulation.paused;
        this.updateSimulationStatus();
    }

    resetSimulation() {
        this.simulation.running = false;
        this.simulation.paused = false;
        this.simulation.speed = 0;
        this.currentWaypointIndex = 0;
        this.vessel.lat = this.waypoints.length > 0 ? this.waypoints[0].lat : 40.0;
        this.vessel.lon = this.waypoints.length > 0 ? this.waypoints[0].lon : -74.0;
        this.updateSimulationStatus();
    }

    updateSimulationStatus() {
        const statusDiv = document.getElementById('statusDisplay');
        let statusText = 'STOPPED';
        let statusClass = 'status-stopped';

        if (this.simulation.running) {
            if (this.simulation.paused) {
                statusText = 'PAUSED';
                statusClass = 'status-paused';
            } else {
                statusText = 'RUNNING';
                statusClass = 'status-running';
            }
        }

        statusDiv.textContent = statusText;
        statusDiv.className = 'value ' + statusClass;
    }

    // ==================== Vessel Simulation ====================

    updateVesselPosition(deltaTime) {
        if (!this.simulation.running || this.simulation.paused) {
            // Even when not moving, point towards next waypoint
            this.updateHeadingTowardsWaypoint();
            // Still update targets for threat monitoring
            this.updateTargetPositions(deltaTime);
            return;
        }

        if (this.currentWaypointIndex >= this.waypoints.length - 1) {
            // Reached final waypoint
            this.simulation.running = false;
            this.updateSimulationStatus();
            return;
        }

        // Interpolate speed smoothly
        if (this.simulation.speed < this.simulation.targetSpeed) {
            this.simulation.speed = Math.min(
                this.simulation.targetSpeed,
                this.simulation.speed + (deltaTime / 1000) * 2
            );
        } else if (this.simulation.speed > this.simulation.targetSpeed) {
            this.simulation.speed = Math.max(
                this.simulation.targetSpeed,
                this.simulation.speed - (deltaTime / 1000) * 2
            );
        }

        const currentWp = this.waypoints[this.currentWaypointIndex];
        const nextWp = this.waypoints[this.currentWaypointIndex + 1];

        // Calculate bearing and distance
        const { bearing, distance } = this.calculateBearingAndDistance(
            this.vessel.lat,
            this.vessel.lon,
            nextWp.lat,
            nextWp.lon
        );

        this.vessel.bearing = bearing;
        this.vessel.heading = bearing;

        // Calculate distance traveled (in degrees, 1 degree ≈ 60 nm at equator)
        // Speed is in knots, convert to degrees per second
        // 1 knot = 1 nm/hour = 1/60 nm/minute
        // 1 degree ≈ 60 nm, so 1 knot ≈ 1/3600 degrees/second
        const speedDegreesPerSecond = (this.simulation.speed / 3600);
        const latChange = Math.cos((bearing * Math.PI) / 180) * speedDegreesPerSecond * (deltaTime / 1000);
        const lonChange = Math.sin((bearing * Math.PI) / 180) * speedDegreesPerSecond * (deltaTime / 1000) / Math.cos((this.vessel.lat * Math.PI) / 180);

        this.vessel.lat += latChange;
        this.vessel.lon += lonChange;

        // Check if reached waypoint (within 0.01 degrees ≈ 0.6 nm)
        const distToNext = this.calculateDistance(
            this.vessel.lat,
            this.vessel.lon,
            nextWp.lat,
            nextWp.lon
        );

        if (distToNext < 0.01) {
            this.currentWaypointIndex++;
        }

        // Update target positions and analyze threats
        this.updateTargetPositions(deltaTime);
    }

    updateHeadingTowardsWaypoint() {
        // Update vessel heading to point towards next waypoint
        if (this.currentWaypointIndex < this.waypoints.length) {
            const nextWp = this.waypoints[this.currentWaypointIndex];
            const { bearing } = this.calculateBearingAndDistance(
                this.vessel.lat,
                this.vessel.lon,
                nextWp.lat,
                nextWp.lon
            );
            this.vessel.heading = bearing;
        }
    }

    calculateBearingAndDistance(lat1, lon1, lat2, lon2) {
        const R = 3440.06595; // Earth's radius in nautical miles
        const dLat = (lat2 - lat1) * (Math.PI / 180);
        const dLon = (lon2 - lon1) * (Math.PI / 180);

        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const distance = R * c;

        const y = Math.sin(dLon) * Math.cos(lat2 * (Math.PI / 180));
        const x = Math.cos(lat1 * (Math.PI / 180)) * Math.sin(lat2 * (Math.PI / 180)) -
            Math.sin(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.cos(dLon);
        let bearing = (Math.atan2(y, x) * (180 / Math.PI) + 360) % 360;

        return { bearing, distance };
    }

    calculateDistance(lat1, lon1, lat2, lon2) {
        const R = 3440.06595; // Earth's radius in nautical miles
        const dLat = (lat2 - lat1) * (Math.PI / 180);
        const dLon = (lon2 - lon1) * (Math.PI / 180);

        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }

    // ==================== Rendering ====================

    render() {
        // Clear canvas
        this.ctx.fillStyle = '#0a1e2e';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        // Draw grid
        this.drawGrid();

        // Draw route
        this.drawRoute();

        // Draw waypoints
        this.drawWaypoints();

        // Draw targets (other vessels)
        this.drawTargets();

        // Draw vessel
        this.drawVessel();

        // Draw compass (if in North-Up mode)
        if (this.orientationMode === 'northUp') {
            this.drawCompass();
        }

        // Draw coordinate info
        this.drawCoordinateInfo();
    }

    drawGrid() {
        const gridStep = 1; // degrees
        const color = '#1a4d5c';
        const width = 0.5;

        this.ctx.strokeStyle = color;
        this.ctx.lineWidth = width;

        // Calculate visible area in lat/lon coordinates
        const topLeft = this.canvasToLatLon(0, 0);
        const bottomRight = this.canvasToLatLon(this.canvas.width, this.canvas.height);

        const minLat = Math.min(topLeft.lat, bottomRight.lat);
        const maxLat = Math.max(topLeft.lat, bottomRight.lat);
        const minLon = Math.min(topLeft.lon, bottomRight.lon);
        const maxLon = Math.max(topLeft.lon, bottomRight.lon);

        // Add padding to ensure grid covers entire visible area
        const padLat = 2;
        const padLon = 2;

        // Vertical lines (longitude)
        const startLon = Math.floor((minLon - padLon) / gridStep) * gridStep;
        const endLon = Math.ceil((maxLon + padLon) / gridStep) * gridStep;
        
        for (let lon = startLon; lon <= endLon; lon += gridStep) {
            const p1 = this.latLonToCanvas(minLat - padLat, lon);
            const p2 = this.latLonToCanvas(maxLat + padLat, lon);
            this.ctx.beginPath();
            this.ctx.moveTo(p1.x, p1.y);
            this.ctx.lineTo(p2.x, p2.y);
            this.ctx.stroke();
        }

        // Horizontal lines (latitude)
        const startLat = Math.floor((minLat - padLat) / gridStep) * gridStep;
        const endLat = Math.ceil((maxLat + padLat) / gridStep) * gridStep;
        
        for (let lat = startLat; lat <= endLat; lat += gridStep) {
            const p1 = this.latLonToCanvas(lat, minLon - padLon);
            const p2 = this.latLonToCanvas(lat, maxLon + padLon);
            this.ctx.beginPath();
            this.ctx.moveTo(p1.x, p1.y);
            this.ctx.lineTo(p2.x, p2.y);
            this.ctx.stroke();
        }
    }

    drawRoute() {
        if (this.routeLegs.length === 0) return;

        this.routeLegs.forEach((leg, index) => {
            const p1 = this.latLonToCanvas(leg.from.lat, leg.from.lon);
            const p2 = this.latLonToCanvas(leg.to.lat, leg.to.lon);

            // Highlight active leg
            if (index === this.currentWaypointIndex) {
                this.ctx.strokeStyle = '#00ff00';
                this.ctx.lineWidth = 3;
            } else {
                this.ctx.strokeStyle = '#1a7fa0';
                this.ctx.lineWidth = 2;
            }

            this.ctx.beginPath();
            this.ctx.moveTo(p1.x, p1.y);
            this.ctx.lineTo(p2.x, p2.y);
            this.ctx.stroke();

            // Draw leg number
            const midX = (p1.x + p2.x) / 2;
            const midY = (p1.y + p2.y) / 2;
            this.ctx.fillStyle = '#1a7fa0';
            this.ctx.font = 'bold 12px Arial';
            this.ctx.fillText(`L${index + 1}`, midX + 5, midY - 5);
        });
    }

    drawWaypoints() {
        this.waypoints.forEach((wp, index) => {
            const pos = this.latLonToCanvas(wp.lat, wp.lon);

            // Draw waypoint circle
            this.ctx.fillStyle = index === this.currentWaypointIndex ? '#ffff00' : '#1a7fa0';
            this.ctx.beginPath();
            this.ctx.arc(pos.x, pos.y, 6, 0, 2 * Math.PI);
            this.ctx.fill();

            // Draw waypoint border
            this.ctx.strokeStyle = '#ffffff';
            this.ctx.lineWidth = 2;
            this.ctx.stroke();

            // Draw waypoint label
            this.ctx.fillStyle = '#ffffff';
            this.ctx.font = 'bold 11px Arial';
            this.ctx.fillText(wp.name, pos.x + 10, pos.y - 8);
        });
    }

    drawTargets() {
        this.targets.forEach(target => {
            const pos = this.latLonToCanvas(target.lat, target.lon);

            // Determine color based on threat level
            let color = '#1aff1a'; // GREEN
            if (target.threatLevel === 'YELLOW') {
                color = '#ffff00';
            } else if (target.threatLevel === 'RED') {
                color = '#ff3333';
            }

            // Draw threat circle (expanding for danger zones)
            if (target.threatLevel !== 'GREEN') {
                this.ctx.strokeStyle = color;
                this.ctx.lineWidth = 1;
                this.ctx.globalAlpha = 0.3;
                this.ctx.beginPath();
                const radiusPixels = target.distance * 40; // Approximate visual scale
                this.ctx.arc(pos.x, pos.y, radiusPixels, 0, 2 * Math.PI);
                this.ctx.stroke();
                this.ctx.globalAlpha = 1.0;
            }

            // Draw target square/diamond
            this.ctx.save();
            this.ctx.translate(pos.x, pos.y);
            this.ctx.rotate((target.heading * Math.PI) / 180);

            this.ctx.fillStyle = color;
            this.ctx.beginPath();
            this.ctx.moveTo(0, -10); // Top
            this.ctx.lineTo(10, 0); // Right
            this.ctx.lineTo(0, 10); // Bottom
            this.ctx.lineTo(-10, 0); // Left
            this.ctx.closePath();
            this.ctx.fill();

            // Border
            this.ctx.strokeStyle = '#ffffff';
            this.ctx.lineWidth = 1;
            this.ctx.stroke();

            this.ctx.restore();

            // Draw target label
            this.ctx.fillStyle = color;
            this.ctx.font = 'bold 10px Arial';
            this.ctx.fillText(target.name, pos.x + 12, pos.y - 8);

            // Draw distance
            this.ctx.fillStyle = '#aaaaaa';
            this.ctx.font = '9px Arial';
            this.ctx.fillText(target.distance.toFixed(1) + 'nm', pos.x + 12, pos.y + 3);
        });
    }

    drawVessel() {
        const pos = this.latLonToCanvas(this.vessel.lat, this.vessel.lon);

        // Always apply vessel heading rotation to point towards waypoint
        const rotation = this.vessel.heading;

        this.ctx.save();
        this.ctx.translate(pos.x, pos.y);
        this.ctx.rotate((rotation * Math.PI) / 180);

        // Vessel hull (triangle)
        this.ctx.fillStyle = '#ff6b35';
        this.ctx.beginPath();
        this.ctx.moveTo(0, -15); // Bow
        this.ctx.lineTo(-10, 15); // Port
        this.ctx.lineTo(10, 15); // Starboard
        this.ctx.closePath();
        this.ctx.fill();

        // Vessel outline
        this.ctx.strokeStyle = '#ffffff';
        this.ctx.lineWidth = 2;
        this.ctx.stroke();

        // Heading indicator (line)
        this.ctx.strokeStyle = '#ffff00';
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.moveTo(0, -15);
        this.ctx.lineTo(0, -25);
        this.ctx.stroke();

        this.ctx.restore();

        // Draw speed vector (if moving)
        if (this.simulation.speed > 0.1) {
            const vectorLength = Math.min(50, this.simulation.speed * 5);
            const vectorEndLat = this.vessel.lat + Math.cos((this.vessel.heading * Math.PI) / 180) * 0.1;
            const vectorEndLon = this.vessel.lon + Math.sin((this.vessel.heading * Math.PI) / 180) * 0.1;
            const endPos = this.latLonToCanvas(vectorEndLat, vectorEndLon);

            this.ctx.strokeStyle = 'rgba(255, 255, 0, 0.5)';
            this.ctx.lineWidth = 1;
            this.ctx.setLineDash([5, 5]);
            this.ctx.beginPath();
            this.ctx.moveTo(pos.x, pos.y);
            this.ctx.lineTo(endPos.x, endPos.y);
            this.ctx.stroke();
            this.ctx.setLineDash([]);
        }
    }

    drawCompass() {
        const compassSize = 50;
        const compassX = this.canvas.width - 80;
        const compassY = 40;

        // Background circle
        this.ctx.fillStyle = 'rgba(10, 30, 46, 0.8)';
        this.ctx.beginPath();
        this.ctx.arc(compassX, compassY, compassSize, 0, 2 * Math.PI);
        this.ctx.fill();

        // Border
        this.ctx.strokeStyle = '#1a7fa0';
        this.ctx.lineWidth = 2;
        this.ctx.stroke();

        // Cardinal directions
        this.ctx.fillStyle = '#ffffff';
        this.ctx.font = 'bold 12px Arial';
        this.ctx.textAlign = 'center';
        this.ctx.fillText('N', compassX, compassY - compassSize + 15);
        this.ctx.fillText('S', compassX, compassY + compassSize - 5);
        this.ctx.fillText('E', compassX + compassSize - 10, compassY + 5);
        this.ctx.fillText('W', compassX - compassSize + 10, compassY + 5);

        // North indicator (red line)
        this.ctx.strokeStyle = '#ff3333';
        this.ctx.lineWidth = 2;
        this.ctx.beginPath();
        this.ctx.moveTo(compassX, compassY);
        this.ctx.lineTo(compassX, compassY - compassSize + 10);
        this.ctx.stroke();

        // Heading indicator (yellow line)
        const headingRad = (this.vessel.heading * Math.PI) / 180;
        this.ctx.strokeStyle = '#ffff00';
        this.ctx.lineWidth = 2;
        this.ctx.beginPath();
        this.ctx.moveTo(compassX, compassY);
        this.ctx.lineTo(
            compassX + Math.sin(headingRad) * (compassSize - 5),
            compassY - Math.cos(headingRad) * (compassSize - 5)
        );
        this.ctx.stroke();
    }

    drawCoordinateInfo() {
        this.ctx.fillStyle = '#00ff00';
        this.ctx.font = '11px Courier New';
        this.ctx.textAlign = 'left';

        const info = [
            `Zoom: ${(this.chart.zoom * 100).toFixed(0)}%`,
            `Pan: (${this.chart.panX.toFixed(0)}, ${this.chart.panY.toFixed(0)})`
        ];

        info.forEach((text, i) => {
            this.ctx.fillText(text, 10, 20 + i * 15);
        });
    }

    // ==================== Information Panel Update ====================

    updateInfoPanel() {
        // Position
        const posText = `${this.vessel.lat.toFixed(4)}°, ${this.vessel.lon.toFixed(4)}°`;
        document.getElementById('positionDisplay').textContent = posText;

        // Speed
        document.getElementById('speedDisplay').textContent = this.simulation.speed.toFixed(1);

        // Heading
        document.getElementById('headingDisplay').textContent = this.vessel.heading.toFixed(0) + '°';

        // Distance to next waypoint
        if (this.currentWaypointIndex < this.waypoints.length) {
            const nextWp = this.waypoints[this.currentWaypointIndex];
            const distance = this.calculateDistance(
                this.vessel.lat,
                this.vessel.lon,
                nextWp.lat,
                nextWp.lon
            );
            document.getElementById('distanceDisplay').textContent = distance.toFixed(2) + ' nm';

            // ETA
            if (this.simulation.speed > 0.1) {
                const hoursToArrival = distance / this.simulation.speed;
                const eta = new Date(Date.now() + hoursToArrival * 60 * 60 * 1000);
                const etaText = eta.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
                document.getElementById('etaDisplay').textContent = etaText;
            } else {
                document.getElementById('etaDisplay').textContent = '--:--';
            }
        }

        // Active leg
        if (this.currentWaypointIndex < this.waypoints.length - 1) {
            const legName = `${this.waypoints[this.currentWaypointIndex].name} → ${this.waypoints[this.currentWaypointIndex + 1].name}`;
            document.getElementById('activeLegDisplay').textContent = legName;
        } else {
            document.getElementById('activeLegDisplay').textContent = 'Complete';
        }

        // Zoom level
        document.getElementById('zoomDisplay').textContent = (this.chart.zoom * 100).toFixed(0) + '%';

        // Pan offset
        document.getElementById('panDisplay').textContent = `(${this.chart.panX.toFixed(0)}, ${this.chart.panY.toFixed(0)})`;

        // Update waypoint list styling
        this.updateRouteLegsList();

        // Update threat list
        this.updateThreatsList();
    }

    updateThreatsList() {
        const threatDiv = document.getElementById('threatsList');
        threatDiv.innerHTML = '';

        if (this.threats.length === 0) {
            threatDiv.innerHTML = '<div style="color: #1aff1a; padding: 10px; text-align: center; font-weight: 600;">NO THREATS</div>';
            return;
        }

        this.threats.forEach((threat, index) => {
            const div = document.createElement('div');
            div.className = `threat-item ${threat.level}`;
            const threat_target = threat.target;
            
            let levelIcon = '🟡'; // YELLOW
            if (threat.level === 'RED') {
                levelIcon = '🔴';
            }

            div.innerHTML = `
                <div class="threat-name">${levelIcon} ${threat_target.name}</div>
                <div class="threat-detail">Range: ${threat.distance.toFixed(2)} nm</div>
                <div class="threat-detail">CPA: ${threat.cpa.toFixed(2)} nm</div>
                <div class="threat-detail">TCPA: ${threat.tcpa.toFixed(1)} min</div>
            `;
            threatDiv.appendChild(div);
        });
    }

    // ==================== Animation Loop ====================

    animate = (currentTime) => {
        if (this.simulation.lastUpdateTime === 0) {
            this.simulation.lastUpdateTime = currentTime;
        }

        const deltaTime = currentTime - this.simulation.lastUpdateTime;
        this.simulation.lastUpdateTime = currentTime;

        // Update vessel position
        this.updateVesselPosition(deltaTime);

        // Render
        this.render();

        // Update info panel
        this.updateInfoPanel();

        requestAnimationFrame(this.animate);
    }
}

// ==================== Initialize on Page Load ====================

let navigationSystem;

document.addEventListener('DOMContentLoaded', () => {
    navigationSystem = new NavigationSystem();
});
