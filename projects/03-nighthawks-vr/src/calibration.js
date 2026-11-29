import { SplatEdit, SplatEditSdf } from '@sparkjsdev/spark';

// Survey fit to original SPZ coordinates. The two rows of stools fix the
// store axes. Scale uses a bar-stool seat height of about 0.65 m above the floor.
const angle = 9.5 * Math.PI / 180;
const unit = .72;
const c = Math.cos(angle) * unit;
const s = Math.sin(angle) * unit;
const rect = (x0, z0, x1, z1) => [[x0,z0],[x1,z0],[x1,z1],[x0,z1]];
// Stool positions set just outside the counter overhang: full cushion visible yet leaving a comfortable walkway.
const legs = [
  [-2.68,.07],[-1.70,.06],[-.79,.08],[.17,.06],[1.10,.07],[1.99,.08],[2.98,.00],
  [3.28,-.96],[3.29,-1.78],[3.27,-2.60],[3.28,-3.46]
];
const stoolFoot = (x,z) => Array.from({length:8}, (_,i) =>
  [x+.060*Math.cos(i*Math.PI/4),z+.060*Math.sin(i*Math.PI/4)]);

export const CAL = {
  scanMatrix: [
    c,0,-s,0, 0,unit,0,0, s,0,c,0,
    10*c+9*s,.18*unit,9*c-10*s,1
  ],
  floorY: .10,
  spawn: [5.92,1.66,2.65],
  lookAt: [3.10,1.72,-1.50],
  // Short-side door; the hinge is on the inside edge of the front jamb.
  door: {position:[3.82,.075,-4.15],yaw:Math.PI/2,width:.92,height:2.05,openAngle:-Math.PI/2},
  woman: {position:[1.96,.10,-1.46],yaw:.16},
  pot: {position:[2.88,1.119,-2.23],yaw:.35},
  cup: {position:[1.96,1.127,-.38],yaw:.42},
  ring: {position:[2.24,1.126,-.37],yaw:-.2},
  stools: legs,
  // These polygons describe connected, pre-inset camera-center regions.
  walkable: [
    rect(-4.45,1.02,7.10,4.50),                       // front sidewalk
    rect(4.27,-6.50,7.10,3.20),                       // side sidewalk
    rect(3.32,-4.94,4.56,-4.29),                      // door threshold
    [[3.16,-4.95],[3.83,-4.95],[4.02,-.27],[3.89,.36],[3.48,.64],[2.57,.68],[2.42,.10],[2.82,-.17],[3.10,-.55]],
    rect(-2.86,.09,3.45,.64)
  ],
  obstacles: legs.map(([x,z])=>stoolFoot(x,z))
};

// The fixed scan includes a dark pane in the measured entrance. Mask that
// narrow volume during rendering so the animated door opens onto the aisle.
export function installDoorOpening(scan, scene) {
  const sdf = new SplatEditSdf({type:'box',opacity:0});
  // Cleanly open from threshold floor up through the transom light between the two pilasters.
  sdf.position.set(3.84, 1.45, -4.61);
  sdf.scale.set(0.16, 1.335, 0.445);
  const edit = new SplatEdit({name:'Phillies doorway',sdfs:[sdf]});
  scene.add(sdf);
  sdf.updateMatrixWorld(true);
  scan.edits = [...(scan.edits ?? []),edit];
}
