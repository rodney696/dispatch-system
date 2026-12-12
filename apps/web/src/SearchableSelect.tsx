import { useEffect, useRef, useState } from "react";

export type SelectOption = { value: string; label: string };

export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Выберите значение",
  disabled = false,
  required = false,
  searchable = true,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const selected = options.find((option) => option.value === value);
  const filtered = options.filter((option) =>
    option.label.toLocaleLowerCase("ru").includes(query.trim().toLocaleLowerCase("ru"))
  );

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    if (searchable) search.current?.focus();
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [open, searchable]);

  return (
    <div className={"search-select" + (disabled ? " disabled" : "")} ref={root}>
      <button
        type="button"
        className="search-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => { setOpen((current) => !current); setQuery(""); }}
      >
        <span className={selected ? "" : "placeholder"}>{selected?.label ?? placeholder}</span>
        <span className="search-select-chevron" aria-hidden="true">⌄</span>
      </button>
      {required && <input className="search-select-required" tabIndex={-1} aria-hidden="true" value={value} required onChange={() => undefined} />}
      {open && (
        <div className="search-select-menu">
          {searchable && <input ref={search} className="search-select-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск…" aria-label="Поиск вариантов" />}
          <div className="search-select-options" role="listbox">
            {filtered.length ? filtered.map((option) => (
              <button
                type="button"
                role="option"
                aria-selected={option.value === value}
                className={"search-select-option" + (option.value === value ? " selected" : "")}
                key={option.value}
                onClick={() => { onChange(option.value); setOpen(false); setQuery(""); }}
              >{option.label}</button>
            )) : <p className="search-select-empty">Ничего не найдено</p>}
          </div>
        </div>
      )}
    </div>
  );
}
