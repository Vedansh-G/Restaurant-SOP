/**
 * Connectivity adapter. Web: navigator.onLine + online/offline events.
 * React Native: replace with @react-native-community/netinfo.
 *
 * Adds a "simulate offline" switch so the offline flow can be demoed on a desktop browser.
 */
type Listener = (online: boolean) => void;

const SIM_KEY = 'sop-worker:simulate-offline';

let simulatedOffline = window.localStorage.getItem(SIM_KEY) === '1';
const listeners = new Set<Listener>();

function compute(): boolean {
  return navigator.onLine && !simulatedOffline;
}

function notify() {
  const online = compute();
  listeners.forEach((l) => l(online));
}

window.addEventListener('online', notify);
window.addEventListener('offline', notify);

export const connectivity = {
  isOnline: compute,
  isSimulatedOffline: () => simulatedOffline,
  setSimulatedOffline(value: boolean) {
    simulatedOffline = value;
    window.localStorage.setItem(SIM_KEY, value ? '1' : '0');
    notify();
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
