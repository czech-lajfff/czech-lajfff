import { VehicleManager, Vehicle } from '../../src/vehicles/Vehicles';
import { RoadMaintenance } from '../../src/activities/RoadMaintenance';
import { vehicleExit } from '../../src/vehicles/vehicleExit';
import { sanitizeMaintenance } from '../../src/save/maintenanceSave';
import { expect, it, vi } from 'vitest';

it('uložení vozu údržby používá tutéž stranu tunelu jako výstup F a po obnově nepřidá dodávku', () => {
  const bore = { id: 28273612, contact: (x, z) => ({ x, z, y: 7, hit: x > 1 }) };
  const collision = { groundAt: vi.fn((_x, _z, _y, _level, inside) => ({ y: inside ? 7 : 21, water: false })), inside: () => false, resolve: () => ({hit: false}), blocksExit: () => false };
  const truck = new Vehicle('van', 0, 0, 0, '#ff0', true, undefined, 'salt');
  truck.pos.y = 7; truck.bore = bore;
  const fleet = Object.assign(Object.create(VehicleManager.prototype),{current:truck,vehicles:[truck],ctx:{collision},bores:[bore]});
  const route = {steps:[{edge:1,forward:true,s0:0,s1:80}],fingerprint:99};
  const task = Object.assign(Object.create(RoadMaintenance.prototype),{work:{truck,route,spans:[[]],mission:{clock:1}},vehicles:fleet,track:{save:()=>[]},ctx:{collision,outdoors:true}});
  const exit = vehicleExit(collision, truck.pos, 0, truck.spec.radius, false, bore);
  expect(task.saveSpot()).not.toBeNull(); expect(exit.x).toBeLessThan(0);
  expect(task.saveSpot()).toEqual({ x:exit.x, z:exit.z, y:7, heading:0 });
  const record = sanitizeMaintenance(JSON.parse(JSON.stringify(task.serialize()))).shift.truck;
  expect(record.tunnelId).toBe(bore.id);
  truck.bore = undefined; truck.pos.y = 21;
  fleet.restoreParkedBore(truck, record.tunnelId);
  expect(truck.bore).toBe(bore);
  expect(truck.pos.y).toBe(7);
  expect(fleet.vehicles).toHaveLength(1);
  // kola se posadí na vozovku tubusu, povrch města nad tunelem se nečte
  expect(collision.groundAt.mock.calls.length).toBeGreaterThan(0);
  expect(collision.groundAt.mock.calls.every(([, , , , inside]) => inside === bore)).toBe(true);
  expect(Math.abs(truck.model.root.position.y - 7)).toBeLessThan(0.2);
  fleet.restoreParkedBore(truck, 123);
  expect(truck.bore).toBeUndefined();
  expect(truck.pos.y).toBe(21);
});

import { OwnCarApp } from '../../src/ui/phoneOwnCar';
import { readOwnCar } from '../../src/vehicles/ownCar';
import { Vector3 } from 'three';
it('načtení jízdy ve vlastní dodávce v tunelu nepřidá druhou dodávku', () => {
  const bore = { id: 28273612, contact: (x, z) => ({x,z,y:7,hit:false}) };
  const ctx = {world:{has:()=>true},time:{abs:10},rig:{target:new Vector3(),snap:vi.fn()},player:{pos:new Vector3(),spawn:vi.fn()},collision:{groundAt:()=>({y:21})}};
  const fleet = Object.assign(Object.create(VehicleManager.prototype),{vehicles:[],ctx,bores:[bore],onEnter:[],onExit:[],enter:vi.fn(),addVehicle(v,y){v.pos.y=y??21;this.vehicles.push(v)}});
  const app = new OwnCarApp(ctx,fleet,{},vi.fn());
  const s = readOwnCar({body:'van',x:120,z:-340,y:7,h:.6,ticket:false,tunnelId:bore.id});
  const owned = app.load(s);
  if(owned && s.tunnelId) fleet.restoreParkedBore(owned, s.tunnelId);
  fleet.restoreBore(bore.id,'van',120,-340,.6);
  expect(fleet.vehicles).toHaveLength(1);
  expect(fleet.enter).toHaveBeenCalledWith(fleet.vehicles[0]);
  expect(fleet.vehicles[0].owned).toBe(true);
  expect(app.serialize().tunnelId).toBe(bore.id);
});
