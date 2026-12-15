export const FIRST_NAMES = [
  'Rahul', 'Amit', 'Suresh', 'Ramesh', 'Vikas', 'Deepak', 'Sanjay', 'Arjun', 'Manish', 'Rakesh',
  'Priya', 'Anjali', 'Sunita', 'Kavita', 'Pooja', 'Meena', 'Rekha', 'Divya', 'Shalini', 'Lakshmi',
  'Imran', 'Salman', 'Farhan', 'Ayesha', 'Zoya', 'Joseph', 'Thomas', 'Mary', 'Gurpreet', 'Harpreet',
  'Karthik', 'Venkatesh', 'Murugan', 'Senthil', 'Ravi', 'Naveen', 'Prakash', 'Ganesh', 'Mahesh', 'Dinesh',
  'Bablu', 'Raju', 'Sonu', 'Pappu', 'Mohan', 'Gopal', 'Shankar', 'Anil', 'Sunil', 'Ajay',
];

export const LAST_NAMES = [
  'Sharma', 'Verma', 'Gupta', 'Singh', 'Kumar', 'Yadav', 'Patel', 'Shah', 'Nair', 'Menon',
  'Iyer', 'Reddy', 'Rao', 'Naidu', 'Pillai', 'Das', 'Ghosh', 'Banerjee', 'Mukherjee', 'Chatterjee',
  'Khan', 'Qureshi', 'Ansari', 'Shaikh', 'Fernandes', 'DSouza', 'Gill', 'Sandhu', 'Joshi', 'Kulkarni',
  'Pawar', 'Jadhav', 'More', 'Thakur', 'Mishra', 'Tiwari', 'Pandey', 'Chauhan', 'Rawat', 'Bisht',
];

export const ROLES = ['Kitchen Staff', 'Kitchen Staff', 'Kitchen Staff', 'Service Staff', 'Service Staff', 'Cashier', 'Housekeeping'];

export const REVIEWERS = ['Anil Kapoor', 'Meera Pillai', 'Sandeep Rawat', 'Fatima Sheikh'];

export const REJECTION_REASONS = [
  'The kitchen floor is not clearly visible. Please capture another photo.',
  'Photo is blurry. Please hold the phone steady and capture again.',
  'Thermometer reading cannot be read. Take a closer photo of the display.',
  'Counter still has food waste on it. Clean again and send a new photo.',
  'Gas valve is not visible in the photo.',
  'Photo is too dark. Switch on the lights and capture again.',
  'This looks like the wrong area. Please photograph the dining hall.',
  'Containers are not labelled with today’s date.',
];

/** Workers whose details are pinned so they match the worker app's demo accounts. */
export const PINNED_WORKERS: Record<string, { name: string; shift: 'MORNING' | 'EVENING' | 'FULL_DAY'; role: string }> = {
  'wrk-out-01-01': { name: 'Rahul Sharma', shift: 'FULL_DAY', role: 'Kitchen Staff' },
  'wrk-out-05-03': { name: 'Priya Nair', shift: 'MORNING', role: 'Service Staff' },
  'wrk-out-09-07': { name: 'Imran Qureshi', shift: 'EVENING', role: 'Kitchen Staff' },
  // Inactive in the v2 org data; the worker app's "inactive account" demo login.
  'wrk-out-04-15': { name: 'Sunil Pawar', shift: 'MORNING', role: 'Housekeeping' },
};
