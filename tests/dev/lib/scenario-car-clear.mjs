export async function driveClear(g, vehicle) {
  const { sweepCapsule, separateCapsules } = await import('/src/vehicles/vehicleCollision.ts');
  const shapeOf = vehicle => {
    if (!vehicle.carSpec || vehicle.spec.water) return null;
    return { x: vehicle.pos.x, z: vehicle.pos.z, heading: vehicle.heading,
      halfLength: vehicle.carSpec.capsuleHalf, radius: vehicle.carSpec.capsuleRadius,
      base: vehicle.pos.y + 0.5, height: vehicle.carSpec.height - 0.5 };
  };
  const shape = shapeOf(vehicle);
  if (!shape) return false;
  const others = g.vehicles.vehicles.filter(other => other !== vehicle).map(shapeOf).filter(Boolean);
  for (const car of g.roads.traffic.cars) {
    others.push({ x: car.x, z: car.z, heading: car.h, halfLength: car.spec.capsuleHalf,
      radius: car.spec.capsuleRadius, base: car.y + 0.5, height: car.spec.height - 0.5 });
  }
  return [1, -1].some(direction => {
    const dx = Math.sin(vehicle.heading) * 6 * direction, dz = Math.cos(vehicle.heading) * 6 * direction;
    const x = shape.x + dx / 2, z = shape.z + dz / 2;
    const reach = shape.halfLength + shape.radius + 7;
    const segments = g.collision.vehicleSegmentsNear(x, z, reach, shape.base, shape.height);
    const circles = g.collision.vehicleObstaclesNear(x, z, reach, shape.base, shape.height);
    // Samostatné sondy zachovají všechny překážky na původním místě.
    if (sweepCapsule(shape, { x: shape.x + dx, z: shape.z + dz, heading: shape.heading },
      shape, segments, circles).hit) return false;
    for (let step = 0; step <= 30; step++) {
      const probe = { ...shape, x: shape.x + dx * step / 30, z: shape.z + dz * step / 30 };
      if (others.some(other => separateCapsules(probe, other).hit)) return false;
    }
    return true;
  });
}
