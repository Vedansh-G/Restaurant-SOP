import type { ChecklistType, SopAssignment, SopStatus, SopTaskDefinition, SopTemplate, SopVersion } from '@/types/model';
import { atTime, dateKey } from '@/utils/date';
import { END_OF_DAY_LIBRARY, START_OF_DAY_LIBRARY } from '../taskLibrary';
import { INITIAL_OWNERSHIP } from './people';

/**
 * MOCK DATA — ten SOP templates with version history and version-pinned assignments.
 * Cases covered: an SOP with three versions where only one Admin moved to v3, a weekly SOP,
 * an SOP on selected weekdays, a draft that was never published and a retired SOP.
 */

const LIBRARY = new Map([...START_OF_DAY_LIBRARY, ...END_OF_DAY_LIBRARY].map((t) => [t.key, t]));

type TaskSpec = string | Omit<SopTaskDefinition, 'id' | 'order' | 'mandatory'> & { key: string; mandatory?: boolean };

function tasks(sopId: string, specs: TaskSpec[]): SopTaskDefinition[] {
  return specs.map((spec, i) => {
    const t = typeof spec === 'string' ? LIBRARY.get(spec) : spec;
    if (!t) throw new Error(`Unknown task ${spec as string}`);
    return {
      id: `${sopId}.${t.key}`,
      order: i + 1,
      title: t.title,
      description: t.description,
      instructions: t.instructions,
      photoRequired: t.photoRequired,
      mandatory: typeof spec === 'string' ? true : (spec.mandatory ?? true),
      deadline: t.deadline,
    };
  });
}

const DEEP_CLEAN: TaskSpec[] = [
  { key: 'deep-hood', title: 'Degrease exhaust hood and filters', description: 'Soak and scrub hood filters; wipe the hood inside and out.', instructions: ['Remove filters and soak in degreaser.', 'Scrub, rinse and refit.', 'Photograph the clean hood.'], photoRequired: true, deadline: '11:30' },
  { key: 'deep-behind', title: 'Clean behind and under equipment', description: 'Move movable equipment and clean the floor and walls behind.', instructions: ['Pull out fryers and tables on wheels.', 'Scrape, mop and dry.', 'Photograph the cleaned area.'], photoRequired: true, deadline: '11:30' },
  { key: 'deep-dish', title: 'Descale dishwasher', description: 'Run the descaling cycle and clean spray arms.', instructions: ['Run the descaling programme.', 'Clean the spray arms and filters.'], photoRequired: false, deadline: '11:00', mandatory: false },
];

const ALLERGEN: TaskSpec[] = [
  { key: 'allergen-labels', title: 'Check allergen labels on prepared food', description: 'Every container of prepared food shows its allergens.', instructions: ['Check each container in the walk-in.', 'Photograph three labels.'], photoRequired: true, deadline: '10:30' },
];

const SCREENING: TaskSpec[] = [
  { key: 'screen-temp', title: 'Staff temperature screening', description: 'Record each staff member’s temperature at entry.', instructions: ['Use the infrared thermometer.', 'Write readings in the register.'], photoRequired: true, deadline: '09:00' },
];

interface SopSpec {
  id: string;
  name: string;
  description: string;
  category: string;
  checklistType: ChecklistType;
  status: SopStatus;
  /** [days ago published, task list] per version, oldest first. */
  versions: [number, TaskSpec[]][];
  draft?: TaskSpec[];
  createdBy: string;
}

const SOP_SPECS: SopSpec[] = [
  {
    id: 'sop-kitchen-open', name: 'Kitchen Opening', category: 'Kitchen', checklistType: 'START_OF_DAY', status: 'PUBLISHED', createdBy: 'adm-01',
    description: 'Safety and hygiene checks before any cooking starts.',
    versions: [
      [140, ['sod-gas', 'sod-fridge', 'sod-kitchen', 'sod-water']],
      [40, ['sod-gas', 'sod-fridge', 'sod-kitchen', 'sod-water', 'sod-handwash']],
      [5, ['sod-uniform', 'sod-gas', 'sod-fridge', 'sod-kitchen', 'sod-water', 'sod-handwash']],
    ],
  },
  {
    id: 'sop-kitchen-close', name: 'Kitchen Closing', category: 'Kitchen', checklistType: 'END_OF_DAY', status: 'PUBLISHED', createdBy: 'adm-02',
    description: 'Shut down, clean and secure the kitchen at close.',
    versions: [
      [140, ['eod-stock', 'eod-cash', 'eod-equipment', 'eod-kitchen', 'eod-fridge']],
      [25, ['eod-stock', 'eod-cash', 'eod-equipment', 'eod-kitchen', 'eod-waste', 'eod-fridge']],
    ],
  },
  {
    id: 'sop-foh-open', name: 'Front of House Opening', category: 'Service', checklistType: 'START_OF_DAY', status: 'PUBLISHED', createdBy: 'adm-01',
    description: 'Dining room and washrooms ready before guests arrive.',
    versions: [[120, ['sod-dining', 'sod-washroom']]],
  },
  {
    id: 'sop-foh-close', name: 'Front of House Closing', category: 'Service', checklistType: 'END_OF_DAY', status: 'PUBLISHED', createdBy: 'adm-04',
    description: 'Reset the dining room and lock up.',
    versions: [[120, ['eod-dining', 'eod-locks']]],
  },
  {
    id: 'sop-deep-clean', name: 'Weekly Deep Clean', category: 'Hygiene', checklistType: 'START_OF_DAY', status: 'PUBLISHED', createdBy: 'adm-02',
    description: 'Monday deep clean of hoods, equipment and dishwasher.',
    versions: [[100, DEEP_CLEAN]],
  },
  {
    id: 'sop-fryer-oil', name: 'Fryer Oil Log', category: 'Food safety', checklistType: 'END_OF_DAY', status: 'PUBLISHED', createdBy: 'adm-02',
    description: 'Daily test of fryer oil quality.',
    versions: [[90, ['eod-oil']]],
  },
  {
    id: 'sop-delivery', name: 'Vendor Delivery Check', category: 'Stores', checklistType: 'START_OF_DAY', status: 'PUBLISHED', createdBy: 'adm-01',
    description: 'Check vegetable deliveries on delivery days.',
    versions: [[90, ['sod-delivery']]],
  },
  {
    id: 'sop-pest', name: 'Pest Control Inspection', category: 'Hygiene', checklistType: 'START_OF_DAY', status: 'PUBLISHED', createdBy: 'adm-04',
    description: 'Thursday inspection of every trap and bait station.',
    versions: [[110, ['sod-pest']]],
  },
  {
    id: 'sop-allergen', name: 'Allergen Labelling', category: 'Food safety', checklistType: 'START_OF_DAY', status: 'DRAFT', createdBy: 'adm-03',
    description: 'Draft — not yet published or assigned.',
    versions: [],
    draft: ALLERGEN,
  },
  {
    id: 'sop-screening', name: 'Staff Temperature Screening', category: 'Health', checklistType: 'START_OF_DAY', status: 'INACTIVE', createdBy: 'adm-01',
    description: 'Retired. Kept for history.',
    versions: [[400, SCREENING]],
  },
];

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export interface SopCatalogue {
  sops: SopTemplate[];
  versions: SopVersion[];
  assignments: SopAssignment[];
}

export function buildSopCatalogue(now: Date): SopCatalogue {
  const ago = (n: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - n);
    return d;
  };
  const agoKey = (n: number) => dateKey(ago(n));
  const agoIso = (n: number, hhmm = '08:00') => atTime(agoKey(n), hhmm).toISOString();

  const versions: SopVersion[] = [];
  const sops: SopTemplate[] = SOP_SPECS.map((spec) => {
    spec.versions.forEach(([days, list], i) =>
      versions.push({
        id: `${spec.id}-v${i + 1}`,
        sopId: spec.id,
        version: i + 1,
        publishedAt: agoIso(days),
        publishedBy: spec.createdBy,
        tasks: tasks(spec.id, list),
      }),
    );
    const firstDay = spec.versions[0]?.[0] ?? 3;
    const lastDay = spec.versions.at(-1)?.[0] ?? 3;
    return {
      id: spec.id,
      name: spec.name,
      description: spec.description,
      category: spec.category,
      checklistType: spec.checklistType,
      status: spec.status,
      currentVersion: spec.versions.length || null,
      draftTasks: spec.draft ? tasks(spec.id, spec.draft) : null,
      createdBy: spec.createdBy,
      createdAt: agoIso(firstDay + 2),
      updatedAt: agoIso(lastDay),
    };
  });

  const assignments: SopAssignment[] = [];
  let n = 0;
  const assign = (
    sopId: string,
    version: number,
    adminIds: string[],
    from: number,
    to: number | null,
    days = ALL_DAYS,
    frequency: 'DAILY' | 'WEEKLY' = 'DAILY',
  ) => {
    for (const adminId of adminIds) {
      assignments.push({
        id: `sa-${String(++n).padStart(3, '0')}`,
        sopId,
        sopVersion: version,
        outletIds: [...INITIAL_OWNERSHIP[adminId]],
        effectiveFrom: agoKey(from),
        effectiveTo: to === null ? null : agoKey(to),
        frequency,
        applicableDays: days,
        active: true,
        createdBy: adminId,
        createdAt: agoIso(from + 1, '17:00'),
      });
    }
  };
  const everyone = Object.keys(INITIAL_OWNERSHIP);

  // Kitchen Opening: v1 → v2 for everyone; only adm-01 moved on to v3.
  assign('sop-kitchen-open', 1, everyone, 140, 41);
  assign('sop-kitchen-open', 2, everyone.filter((a) => a !== 'adm-01'), 40, null);
  assign('sop-kitchen-open', 2, ['adm-01'], 40, 5);
  assign('sop-kitchen-open', 3, ['adm-01'], 4, null);
  assign('sop-kitchen-close', 1, everyone, 140, 26);
  assign('sop-kitchen-close', 2, everyone, 25, null);
  assign('sop-foh-open', 1, ['adm-01', 'adm-02'], 120, null);
  assign('sop-foh-close', 1, ['adm-03', 'adm-04'], 120, null);
  assign('sop-deep-clean', 1, everyone, 100, null, [1], 'WEEKLY');
  assign('sop-fryer-oil', 1, ['adm-02', 'adm-04'], 90, null);
  assign('sop-delivery', 1, ['adm-01'], 90, null, [1, 3, 5]);
  assign('sop-pest', 1, everyone, 110, null, [4], 'WEEKLY');
  // Retired SOP: its assignment ended long before the history window.
  assign('sop-screening', 1, ['adm-01'], 400, 200);
  const retired = assignments.at(-1)!;
  retired.active = false;

  return { sops, versions, assignments };
}
