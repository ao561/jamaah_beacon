import { expect, it } from 'vitest';
import { activeQuery } from './active';
import { areaFor } from './area';

const area = areaFor([51.5, -0.12]);
const id = '11111111-1111-4111-8111-111111111111';

it('also asks for the beacon from a shared link, wherever it is', () => {
  expect(activeQuery(area, id).get('or')).toMatch(/^\(and\(latitude.*\),id\.eq\.11111111-1111-4111-8111-111111111111\)$/);
});

it("never puts anything from the address bar into the query unless it's an id", () => {
  for (const bad of ['', 'x', `${id},latitude.gte.0`, `${id})`]) expect(activeQuery(area, bad).get('or')).not.toContain('id.eq');
});
