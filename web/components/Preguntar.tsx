"use client";
import { useRef, useState } from "react";

type Props = { onPreguntar: (p: string) => void; ocupado?: boolean; grande?: boolean; ejemplo: string; atajo?: boolean };

export default function Preguntar({ onPreguntar, ocupado, grande, ejemplo, atajo }: Props) {
  const [v, setV] = useState("");
  const campo = useRef<HTMLTextAreaElement>(null);
  const enviar = () => {
    const p = v.trim();
    if (!p) return campo.current?.focus();
    if (ocupado) return;
    setV("");
    if (campo.current) campo.current.style.height = "";
    // En el celular se baja el teclado para que se vea la respuesta.
    if (matchMedia("(pointer: coarse)").matches) campo.current?.blur();
    onPreguntar(p);
  };
  return (
    <form
      className={grande ? "preguntar grande" : "preguntar"}
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
    >
      <textarea
        ref={campo}
        rows={1}
        maxLength={500}
        value={v}
        data-atajo={atajo || undefined}
        aria-label="Tu pregunta"
        autoComplete="off"
        placeholder={ejemplo}
        enterKeyHint="send"
        onChange={(e) => {
          setV(e.target.value);
          e.target.style.height = "auto";
          e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            enviar();
          }
        }}
      />
      <button type="submit" disabled={ocupado}>
        {ocupado ? "Buscando" : "Preguntar"}
      </button>
    </form>
  );
}
