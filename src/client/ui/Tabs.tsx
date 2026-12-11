import { type KeyboardEvent, type ReactNode, useRef } from "react";

export interface TabDef {
  id: string;
  label: string;
  count?: number;
}

interface TabsProps {
  label: string;
  tabs: readonly TabDef[];
  selected: string;
  onSelect(id: string): void;
  idPrefix: string;
}

export const tabId = (prefix: string, id: string) => `${prefix}-tab-${id}`;
export const panelId = (prefix: string) => `${prefix}-panel`;

export function Tabs({ label, tabs, selected, onSelect, idPrefix }: TabsProps) {
  const refs = useRef(new Map<string, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent) => {
    const index = tabs.findIndex((tab) => tab.id === selected);
    const keys: Record<string, number> = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    const next = keys[event.key] === undefined ? undefined : tabs[keys[event.key] as number];
    if (!next) return;
    event.preventDefault();
    onSelect(next.id);
    refs.current.get(next.id)?.focus();
  };

  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          ref={(el) => {
            if (el) refs.current.set(tab.id, el);
          }}
          type="button"
          role="tab"
          id={tabId(idPrefix, tab.id)}
          className="tab"
          aria-selected={tab.id === selected}
          aria-controls={panelId(idPrefix)}
          tabIndex={tab.id === selected ? 0 : -1}
          onClick={() => onSelect(tab.id)}
        >
          {tab.label}
          {tab.count !== undefined && <span className="tab-count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function TabPanel(props: { idPrefix: string; selected: string; children: ReactNode }) {
  return (
    <div
      role="tabpanel"
      id={panelId(props.idPrefix)}
      aria-labelledby={tabId(props.idPrefix, props.selected)}
      className="tabpanel"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable tab panel must be keyboard reachable
      tabIndex={0}
    >
      {props.children}
    </div>
  );
}
