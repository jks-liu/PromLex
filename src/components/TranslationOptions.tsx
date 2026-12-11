import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Glossary, Provider } from "../types";

const LANGUAGES = ["en", "zh-CN", "zh-TW", "ja", "ko", "fr", "de", "es", "ru", "ar", "tlh", "火星文"];

export interface TranslationOptionsValue {
  sourceLanguage: string;
  targetLanguage: string;
  providerId: string;
  glossaryIds: string[];
}

interface TranslationOptionsProps {
  value: TranslationOptionsValue;
  onChange: (next: TranslationOptionsValue) => void;
  providers: Provider[];
  glossaries: Glossary[];
}

export function languageLabel(language: string, translate: (key: string) => string) {
  const normalized = language === "zh" ? "zh-CN" : language;
  return LANGUAGES.includes(normalized) ? translate(`languages.${normalized}`) : language;
}

export function TranslationOptions({ value, onChange, providers, glossaries }: TranslationOptionsProps) {
  const { t } = useTranslation();
  const update = (patch: Partial<TranslationOptionsValue>) => onChange({ ...value, ...patch, sourceLanguage: "auto" });

  const toggleGlossary = (id: string) => {
    const glossaryIds = value.glossaryIds.includes(id)
      ? value.glossaryIds.filter((item) => item !== id)
      : [...value.glossaryIds, id];
    update({ glossaryIds });
  };

  return (
    <div className="translation-options">
      <div className="target-language-option">
        <LanguageInput
          label={t("translate.targetLanguage")}
          value={value.targetLanguage}
          onChange={(targetLanguage) => update({ targetLanguage })}
        />
        <small className="language-custom-hint">{t("languages.customHint")}</small>
      </div>
      <label>
        <span>{t("translate.provider")}</span>
        <select value={value.providerId} onChange={(event) => update({ providerId: event.target.value })}>
          {providers.filter((provider) => provider.enabled).map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
        </select>
      </label>
      <fieldset className="glossary-picker">
        <legend>{t("translate.glossaries")}</legend>
        <div>
          {glossaries.length === 0 && <span className="muted">{t("common.none")}</span>}
          {glossaries.map((glossary) => (
            <label key={glossary.id} className="check-row">
              <input type="checkbox" checked={value.glossaryIds.includes(glossary.id)} onChange={() => toggleGlossary(glossary.id)} />
              <span>{glossary.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function LanguageInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const listId = useId();
  const languages = LANGUAGES;
  const selectedLanguage = value === "zh" ? "zh-CN" : value;
  const displayValue = languageLabel(value, t);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className="language-input" ref={rootRef}>
      <label htmlFor={inputId}>{label}</label>
      <div className="language-combobox">
        <input
          id={inputId}
          value={displayValue}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") setOpen(true);
          }}
          placeholder={t("languages.customPlaceholder")}
          spellCheck={false}
          role="combobox"
          aria-autocomplete="none"
          aria-expanded={open}
          aria-controls={listId}
        />
        <button
          className="language-list-button"
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-label={t("languages.showOptions")}
          aria-expanded={open}
          aria-controls={listId}
          tabIndex={-1}
        >
          <ChevronDown size={16} />
        </button>
        {open && (
          <div className="language-options" id={listId} role="listbox">
            {languages.map((language) => (
              <button
                type="button"
                role="option"
                aria-selected={selectedLanguage === language}
                className={selectedLanguage === language ? "selected" : ""}
                key={language}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(language);
                  setOpen(false);
                }}
              >
                <span>{t(`languages.${language}`)}</span>
                <small>{language}</small>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
