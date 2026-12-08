// Landmark GLB models of the Jukjeon campus and the surveyed buildings they replace.
//
// To add a modelled building: write scripts/model-<name>.py with scripts/campuskit.py, register it in
// scripts/campus-models.json, run `npm run campus:models -- <name>`, then add an entry here. Each placement puts
// the whole file, or one named node of it, at a survey point (x, height above the map datum, z) with a yaw;
// `replaces` lists the OSM building ids that campusArchitecture.ts then leaves out of the procedural massing.
import {
  concertHallId, eastHallFoot, eastHalls, engineeringHalls, historyBase, historyForecourt, historyHallId, hyedangBase,
  hyedangForecourt, hyedangHallId, libraryBase, libraryForecourt, libraryId,
} from './campusLayout.ts';

export type ModelPlacement = { name: string; node?: string; at: [x: number, y: number, z: number]; yaw: number };
export type CampusModel = { file: string; replaces: number[]; placements: ModelPlacement[] };

type Frame = { point: (u: number, v: number) => [number, number]; yaw: number };
const at = (frame: Frame, base: number, name: string, node?: string): ModelPlacement => {
  const [x, z] = frame.point(0, 0);
  return { name, node, at: [x, base, z], yaw: frame.yaw };
};

export const campusModels: CampusModel[] = [
  {
    file: 'campus/dankook-history', replaces: [historyHallId, concertHallId],
    placements: [at(historyForecourt, historyBase, 'DanKook History Museum and Concert Hall')],
  },
  { file: 'campus/hyedang', replaces: [hyedangHallId], placements: [at(hyedangForecourt, hyedangBase, 'Hyedang Hall and entry terrace')] },
  { file: 'campus/library', replaces: [libraryId], placements: [at(libraryForecourt, libraryBase, 'Toegye Memorial Central Library')] },
  {
    // One model, three halls: the bar and the head each stand on their own floor level on the slope.
    file: 'campus/engineering', replaces: engineeringHalls.map(hall => hall.id),
    placements: engineeringHalls.flatMap(hall => [
      at(hall.frame, hall.datum, `${hall.label} classroom bar`, 'EngineeringBar'),
      at(hall.frame, hall.headDatum, `${hall.label} head block`, 'EngineeringHead'),
    ]),
  },
  {
    // 인문관·상경관·사범관: one node per hall, drawn in survey metres from the bottom centre at the foot of its walls.
    file: 'campus/east-halls', replaces: eastHalls.map(hall => hall.id),
    placements: eastHalls.map(hall => ({
      name: `${hall.label} (${hall.node})`, node: hall.node, at: [hall.origin[0], hall.datum + eastHallFoot, hall.origin[1]], yaw: 0,
    })),
  },
];

export const modelledBuildings = new Set(campusModels.flatMap(model => model.replaces));
