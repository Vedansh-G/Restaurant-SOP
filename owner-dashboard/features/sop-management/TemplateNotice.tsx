import { Info } from 'lucide-react';

export function TemplateNotice() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return (
    <div className="flex gap-3 rounded-xl border border-primary/20 bg-primary-soft px-4 py-3 text-sm">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      <p className="text-ink-soft">
        <span className="font-medium text-ink">These are reusable templates.</span> Changes apply to checklists generated from{' '}
        {tomorrow.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}. Today’s checklists and past records are
        not changed.
      </p>
    </div>
  );
}
