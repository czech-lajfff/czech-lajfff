import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { limitPhotoPosition } from '../../src/ui/photoBounds';

it('oko drží nad zemí i hladinou, strmý svah mimo dolet odmítne', () => {
  const pos = new Vector3(), anchor = new Vector3();
  const floor = { y: 1, level: 8, water: false };
  limitPhotoPosition(pos, new Vector3(3, -4, 0), anchor, floor);
  expect(pos.y).toBe(1.5);
  limitPhotoPosition(pos, new Vector3(3, -4, 0), anchor, { ...floor, water: true });
  expect(pos.y).toBe(8.35);
  limitPhotoPosition(pos, new Vector3(30, 0, 0), anchor, floor);
  expect(pos.toArray()).toEqual([3, 8.35, 0]);
});
