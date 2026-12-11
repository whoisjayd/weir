import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import "./shortcuts.css";

const SHORTCUTS = [
  { keys: "j", action: "Open the next, older event" },
  { keys: "k", action: "Open the previous, newer event" },
  { keys: "c", action: "Copy the selected event as cURL" },
  { keys: "r", action: "Go to Replay and focus the target URL" },
  { keys: "/", action: "Focus the event filter" },
  { keys: "?", action: "Show this list" },
  { keys: "Esc", action: "Close a dialog or drawer" },
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts">
      <p className="field-hint">Single keys work when you are not typing in a field.</p>
      <dl className="shortcut-list">
        {SHORTCUTS.map((item) => (
          <div key={item.keys} className="shortcut-row">
            <dt>
              <kbd>{item.keys}</kbd>
            </dt>
            <dd>{item.action}</dd>
          </div>
        ))}
      </dl>
      <div className="dialog-actions">
        <button type="button" className="btn btn-primary" data-autofocus onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

export function ShortcutsButton({ onOpen }: { onOpen(): void }) {
  return (
    <Button variant="quiet" icon="keyboard" onClick={onOpen}>
      Shortcuts
    </Button>
  );
}
