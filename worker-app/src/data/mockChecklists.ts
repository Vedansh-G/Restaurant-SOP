import type { ChecklistType, Shift } from '../types/domain';

export interface TemplateTaskSeed {
  templateTaskId: string;
  title: string;
  description: string;
  instructions: string[];
  photoRequired: boolean;
  deadline: string;
}

export const START_OF_DAY_TASKS: TemplateTaskSeed[] = [
  {
    templateTaskId: 'tt-sod-gas',
    title: 'Check gas connections',
    description: 'Make sure all gas pipes and knobs are safe before cooking starts.',
    instructions: [
      'Smell for gas near the cylinder bank and stoves.',
      'Check each pipe for cracks or loose clamps.',
      'Make sure all knobs are OFF before opening the main valve.',
      'Take a photo of the cylinder bank with the valves visible.',
    ],
    photoRequired: true,
    deadline: '09:00',
  },
  {
    templateTaskId: 'tt-sod-fridge',
    title: 'Record refrigerator temperature',
    description: 'Fridge must be between 1°C and 5°C. Freezer at −18°C or colder.',
    instructions: [
      'Open each fridge and freezer and read the thermometer.',
      'Take a clear photo where the temperature number can be read.',
      'If a fridge is above 5°C, tell the manager immediately.',
    ],
    photoRequired: true,
    deadline: '09:00',
  },
  {
    templateTaskId: 'tt-sod-kitchen',
    title: 'Clean kitchen',
    description: 'Counters, floor and cooking range must be clean before prep.',
    instructions: [
      'Wipe all counters with sanitiser.',
      'Sweep and mop the full kitchen floor.',
      'Take one wide photo showing the floor and counters.',
    ],
    photoRequired: true,
    deadline: '09:30',
  },
  {
    templateTaskId: 'tt-sod-dining',
    title: 'Clean dining area',
    description: 'Tables, chairs and floor ready for guests.',
    instructions: [
      'Wipe all tables and chairs.',
      'Sweep and mop the floor.',
      'Set menus, napkins and water jugs on every table.',
      'Take a photo of the full dining hall from the entrance.',
    ],
    photoRequired: true,
    deadline: '10:30',
  },
  {
    templateTaskId: 'tt-sod-water',
    title: 'Check water supply',
    description: 'Make sure tap water and RO drinking water are both working.',
    instructions: [
      'Open the kitchen and washroom taps and check the flow.',
      'Check the RO machine shows a green light.',
      'If either is not working, inform the manager.',
    ],
    photoRequired: false,
    deadline: '10:00',
  },
];

export const END_OF_DAY_TASKS: TemplateTaskSeed[] = [
  {
    templateTaskId: 'tt-eod-cash',
    title: 'Count and record cash',
    description: 'Count the cash drawer and match it with the day’s sales report.',
    instructions: [
      'Count all notes and coins in the drawer.',
      'Write the total on the cash sheet and sign it.',
      'Take a photo of the signed cash sheet next to the counted cash.',
    ],
    photoRequired: true,
    deadline: '23:15',
  },
  {
    templateTaskId: 'tt-eod-equipment',
    title: 'Switch off kitchen equipment',
    description: 'All stoves, ovens, fryers and exhaust fans must be off.',
    instructions: [
      'Turn off every burner, oven and fryer.',
      'Close the main gas valve.',
      'Switch off exhaust fans and lights in the kitchen.',
      'Take a photo of the closed main gas valve.',
    ],
    photoRequired: true,
    deadline: '23:30',
  },
  {
    templateTaskId: 'tt-eod-kitchen',
    title: 'Clean kitchen',
    description: 'Leave the kitchen clean for the morning team.',
    instructions: [
      'Wash all utensils and put them away.',
      'Empty and clean all dustbins.',
      'Mop the floor and take a wide photo of the kitchen.',
    ],
    photoRequired: true,
    deadline: '23:30',
  },
  {
    templateTaskId: 'tt-eod-stock',
    title: 'Store remaining stock properly',
    description: 'Cover, label and store all leftover ingredients.',
    instructions: [
      'Cover every container with a lid or cling film.',
      'Label each container with today’s date.',
      'Put items back in the correct fridge or shelf.',
      'Take a photo of the open fridge showing labelled items.',
    ],
    photoRequired: true,
    deadline: '23:00',
  },
  {
    templateTaskId: 'tt-eod-fridge',
    title: 'Check refrigerator before closing',
    description: 'All fridge doors shut properly and temperature is normal.',
    instructions: [
      'Push every fridge and freezer door closed and check the seal.',
      'Read the thermometer — fridge 1–5°C, freezer −18°C or colder.',
    ],
    photoRequired: false,
    deadline: '23:45',
  },
];

export const TEMPLATE_VERSION: Record<ChecklistType, number> = {
  START_OF_DAY: 3,
  END_OF_DAY: 2,
};

/** Which checklists a worker gets, by shift. */
export const CHECKLISTS_FOR_SHIFT: Record<Shift, ChecklistType[]> = {
  MORNING: ['START_OF_DAY'],
  EVENING: ['END_OF_DAY'],
  FULL_DAY: ['START_OF_DAY', 'END_OF_DAY'],
};

/**
 * Pre-existing state for the demo so every status is visible on first login.
 * Keys are templateTaskIds; the value says what earlier today looked like.
 */
export type SeedOutcome =
  | { kind: 'approved'; minutesAgo: number }
  | { kind: 'pending'; minutesAgo: number }
  | { kind: 'rejected'; minutesAgo: number; reason: string };

export const SEEDED_OUTCOMES: Record<string, SeedOutcome> = {
  'tt-sod-gas': { kind: 'approved', minutesAgo: 140 },
  'tt-sod-kitchen': {
    kind: 'rejected',
    minutesAgo: 95,
    reason: 'The kitchen floor is not clearly visible. Please capture another photo.',
  },
  'tt-sod-fridge': { kind: 'pending', minutesAgo: 40 },
};

export const MOCK_REVIEWER = 'Anil Kapoor (Supervisor)';

/** Shown in history as yesterday's work. */
export const PAST_DAYS_TO_SEED = 3;
