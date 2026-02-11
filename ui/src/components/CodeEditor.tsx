import { useEffect, useRef, useCallback } from "react";
import { type Theme, themeColors } from "../theme";

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  theme?: Theme;
}

export default function CodeEditor({ value, onChange, readOnly = false, theme = "light" }: CodeEditorProps) {
  const colors = themeColors(theme);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isExternalUpdate = useRef(false);

  // Sync external value changes to textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (textarea.value === value) return;

    isExternalUpdate.current = true;
    textarea.value = value;
    isExternalUpdate.current = false;
  }, [value]);

  const handleInput = useCallback(() => {
    if (isExternalUpdate.current) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    onChange(textarea.value);
  }, [onChange]);

  return (
    <div style={{ width: "100%", height: "100%", position: "relative" }}>
      <textarea
        ref={textareaRef}
        defaultValue={value}
        onInput={handleInput}
        readOnly={readOnly}
        spellCheck={false}
        style={{
          width: "100%",
          height: "100%",
          resize: "none",
          border: "none",
          outline: "none",
          padding: "12px 16px",
          fontSize: 13,
          lineHeight: "20px",
          fontFamily: "'SF Mono', 'Fira Code', 'Fira Mono', Menlo, Consolas, monospace",
          backgroundColor: colors.editorBg,
          color: theme === "dark" ? "#e4e4e7" : "#09090b",
          caretColor: theme === "dark" ? "#e4e4e7" : "#09090b",
          tabSize: 2,
          whiteSpace: "pre",
          overflowWrap: "normal",
          overflowX: "auto",
          overflowY: "auto",
          boxSizing: "border-box",
          opacity: readOnly ? 0.7 : 1,
        }}
      />
    </div>
  );
}
