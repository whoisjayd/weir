import type { Ref } from "react";
import type { EventFilter } from "../../lib/events";
import { Icon } from "../../ui/Icon";

interface EventFilterBarProps {
  filter: EventFilter;
  methods: string[];
  onChange(filter: EventFilter): void;
  inputRef: Ref<HTMLInputElement>;
}

export function EventFilterBar({ filter, methods, onChange, inputRef }: EventFilterBarProps) {
  return (
    <search className="ev-filter">
      <div className="ev-search">
        <Icon name="search" />
        <input
          ref={inputRef}
          className="input"
          type="search"
          name="filter"
          aria-label="Filter events by path or text"
          placeholder="Filter by path or text"
          autoComplete="off"
          spellCheck={false}
          value={filter.text}
          onChange={(event) => onChange({ ...filter, text: event.target.value })}
        />
      </div>
      <select
        className="input ev-method"
        aria-label="Filter by method"
        value={filter.method}
        onChange={(event) => onChange({ ...filter, method: event.target.value })}
      >
        <option value="">All methods</option>
        {methods.map((method) => (
          <option key={method} value={method}>
            {method}
          </option>
        ))}
      </select>
    </search>
  );
}
