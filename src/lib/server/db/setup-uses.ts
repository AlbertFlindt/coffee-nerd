// What every My setup uses (espresso's in `user_settings`, the other methods' in `method_setup`):
// gear and routines a My setup uses keep their Default chip and cannot be archived (docs/SPEC.md §1.7).
import { eq } from 'drizzle-orm';
import type { BrewMethod } from '../../domain/method';
import type { Queryable } from './client';
import { methodSetup, userSettings } from './schema';

export type SetupUses = {
  /** Gear any My setup uses. */
  gear: Set<string>;
  /** The methods whose My setup uses each routine. */
  routines: Map<string, BrewMethod[]>;
  /** Gear by the method whose My setup uses it. */
  gearByMethod: Map<BrewMethod, Set<string>>;
  /** The methods whose My setup is set up: espresso's once it has a machine, the others once saved. */
  setUp: Set<BrewMethod>;
};

export function setupUses(db: Queryable, ownerId: string): SetupUses {
  const uses: SetupUses = {
    gear: new Set(),
    routines: new Map(),
    gearByMethod: new Map(),
    setUp: new Set()
  };
  const add = (method: BrewMethod, gearIds: (string | null)[], routineId: string | null) => {
    const own = uses.gearByMethod.get(method) ?? new Set<string>();
    for (const id of gearIds)
      if (id) {
        uses.gear.add(id);
        own.add(id);
      }
    uses.gearByMethod.set(method, own);
    if (routineId) uses.routines.set(routineId, [...(uses.routines.get(routineId) ?? []), method]);
  };
  const settings = db.select().from(userSettings).where(eq(userSettings.userId, ownerId)).get();
  if (settings?.defaultMachineId) uses.setUp.add('espresso');
  if (settings)
    add(
      'espresso',
      [settings.defaultMachineId, settings.defaultGrinderId, settings.defaultBasketId],
      settings.defaultRoutineId
    );
  for (const row of db.select().from(methodSetup).where(eq(methodSetup.userId, ownerId)).all()) {
    uses.setUp.add(row.method);
    add(row.method, [row.brewerId, row.grinderId, row.holderId], row.routineId);
  }
  return uses;
}
