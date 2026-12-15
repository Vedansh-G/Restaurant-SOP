/**
 * MOCK DATA — accounts offered on the demo login screen. All use DEMO_PASSWORD.
 * Not real authentication: there are no stored credentials or tokens.
 */
export interface DemoAccount {
  userId: string;
  note: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  { userId: 'usr-owner', note: 'All 20 outlets' },
  { userId: 'adm-01', note: '6 outlets · Mumbai, Pune, Ahmedabad' },
  { userId: 'adm-03', note: 'Received Connaught Place 10 days ago' },
  { userId: 'adm-04', note: 'Lost Connaught Place 10 days ago' },
  { userId: 'adm-05', note: 'Inactive — sign-in is refused' },
  { userId: 'sup-01', note: 'Supervises two outlets' },
  { userId: 'sup-35', note: 'Only Supervisor at an unassigned outlet' },
  { userId: 'sup-22', note: 'Deactivated yesterday — sign-in is refused' },
];
