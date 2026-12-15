import type { SopTemplateTask } from '@/types/domain';

type LibraryTask = Omit<SopTemplateTask, 'id'> & { key: string; core?: boolean };

/** Core tasks every outlet has; the rest are picked per outlet so templates differ. */
export const START_OF_DAY_LIBRARY: LibraryTask[] = [
  { key: 'sod-gas', core: true, title: 'Check gas connections', description: 'Inspect pipes, clamps and knobs before cooking starts.', instructions: ['Smell for gas near the cylinder bank.', 'Check pipes for cracks or loose clamps.', 'Photograph the cylinder bank with valves visible.'], photoRequired: true, deadline: '09:00' },
  { key: 'sod-fridge', core: true, title: 'Record refrigerator temperature', description: 'Fridge 1–5°C, freezer −18°C or colder.', instructions: ['Read each thermometer.', 'Photograph the display so the number is readable.', 'Report anything out of range to the manager.'], photoRequired: true, deadline: '09:00' },
  { key: 'sod-kitchen', core: true, title: 'Clean kitchen', description: 'Counters, floor and cooking range clean before prep.', instructions: ['Sanitise all counters.', 'Sweep and mop the floor.', 'Take one wide photo of floor and counters.'], photoRequired: true, deadline: '09:30' },
  { key: 'sod-dining', core: true, title: 'Clean dining area', description: 'Tables, chairs and floor ready for guests.', instructions: ['Wipe tables and chairs.', 'Mop the floor.', 'Photograph the hall from the entrance.'], photoRequired: true, deadline: '10:30' },
  { key: 'sod-water', core: true, title: 'Check water supply', description: 'Tap water and RO drinking water both working.', instructions: ['Check tap flow in kitchen and washrooms.', 'Confirm RO machine shows a green light.'], photoRequired: false, deadline: '10:00' },
  { key: 'sod-handwash', title: 'Refill handwash stations', description: 'Soap, sanitiser and paper towels at every sink.', instructions: ['Refill soap and sanitiser.', 'Restock paper towels.'], photoRequired: true, deadline: '09:30' },
  { key: 'sod-delivery', title: 'Receive and check vegetable delivery', description: 'Check quantity and freshness against the order.', instructions: ['Weigh deliveries.', 'Reject spoiled items.', 'Photograph the signed delivery slip.'], photoRequired: true, deadline: '10:00' },
  { key: 'sod-pest', title: 'Check pest traps', description: 'Inspect glue boards and bait stations.', instructions: ['Check every trap location.', 'Replace full glue boards.'], photoRequired: false, deadline: '10:00' },
  { key: 'sod-washroom', title: 'Clean guest washrooms', description: 'Washrooms clean, dry and stocked.', instructions: ['Clean basins and toilets.', 'Mop and dry the floor.', 'Photograph the washroom.'], photoRequired: true, deadline: '11:00' },
  { key: 'sod-uniform', title: 'Uniform and hygiene check', description: 'All staff in clean uniform with caps and gloves.', instructions: ['Check uniforms, caps and nails.', 'Photograph the team at briefing.'], photoRequired: true, deadline: '09:15' },
];

export const END_OF_DAY_LIBRARY: LibraryTask[] = [
  { key: 'eod-cash', core: true, title: 'Count and record cash', description: 'Match the cash drawer with the sales report.', instructions: ['Count notes and coins.', 'Sign the cash sheet.', 'Photograph the sheet beside the counted cash.'], photoRequired: true, deadline: '23:15' },
  { key: 'eod-equipment', core: true, title: 'Switch off kitchen equipment', description: 'Stoves, ovens, fryers and exhausts off.', instructions: ['Turn off every burner and oven.', 'Close the main gas valve.', 'Photograph the closed valve.'], photoRequired: true, deadline: '23:30' },
  { key: 'eod-kitchen', core: true, title: 'Clean kitchen', description: 'Leave the kitchen clean for the morning team.', instructions: ['Wash and store utensils.', 'Empty dustbins.', 'Mop and photograph the kitchen.'], photoRequired: true, deadline: '23:30' },
  { key: 'eod-stock', core: true, title: 'Store remaining stock properly', description: 'Cover, label and store leftover ingredients.', instructions: ['Cover every container.', 'Label with today’s date.', 'Photograph the open fridge.'], photoRequired: true, deadline: '23:00' },
  { key: 'eod-fridge', core: true, title: 'Check refrigerator before closing', description: 'Doors sealed and temperature normal.', instructions: ['Check every door seal.', 'Read the thermometers.'], photoRequired: false, deadline: '23:45' },
  { key: 'eod-waste', title: 'Dispose of kitchen waste', description: 'Segregate wet and dry waste for pickup.', instructions: ['Separate wet and dry waste.', 'Tie bags and move to the pickup point.'], photoRequired: true, deadline: '23:30' },
  { key: 'eod-oil', title: 'Record fryer oil condition', description: 'Check oil colour and log whether it needs changing.', instructions: ['Check oil with the test strip.', 'Photograph the strip result.'], photoRequired: true, deadline: '23:00' },
  { key: 'eod-locks', title: 'Lock doors and windows', description: 'All entry points locked; shutters down.', instructions: ['Lock back door and store room.', 'Bring shutters down.'], photoRequired: false, deadline: '23:59' },
  { key: 'eod-dining', title: 'Reset dining area', description: 'Chairs up, floor mopped, tables wiped.', instructions: ['Wipe tables.', 'Put chairs up.', 'Mop and photograph the floor.'], photoRequired: true, deadline: '23:30' },
];

export type { LibraryTask };
