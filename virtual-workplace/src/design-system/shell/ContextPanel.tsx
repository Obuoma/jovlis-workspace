import { Bot, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { usePreferences } from '../theme';
import { clampPanelWidth } from '../preferences';

/** Right-hand context panel (300–340 px): task brief, hints and the AI assistant. */
export function ContextPanel({ children, onClose }: { children?: ReactNode; onClose: () => void }) {
  const { prefs, setPref } = usePreferences();
  return (
    <aside aria-label="Context panel" style={{ width: prefs.contextPanelWidth }} className="hidden h-full shrink-0 flex-col border-l border-line bg-surface xl:flex">
      <div className="flex h-14 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-2 text-[13px] font-semibold"><Bot size={16} aria-hidden /> Assistant and task notes</div>
        <button onClick={onClose} aria-label="Close context panel" className="grid size-7 place-items-center rounded-md text-text-2 hover:bg-hover hover:text-text"><X size={15} aria-hidden /></button>
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto p-4 text-[13px]">
        {children ?? (
          <div className="space-y-3 text-text-2">
            <p>The JOVLIS AI Assistant will appear here. In development it runs as a mock: it never calls a paid AI service and never completes graded work for you.</p>
          </div>
        )}
      </div>
      <div className="border-t border-line px-4 py-2">
        <label className="flex items-center justify-between gap-2 text-[12px] text-text-2">
          Panel width
          <input type="range" min={300} max={340} step={4} value={prefs.contextPanelWidth} onChange={(e) => setPref('contextPanelWidth', clampPanelWidth(Number(e.target.value)))} aria-label="Context panel width" />
        </label>
      </div>
    </aside>
  );
}
