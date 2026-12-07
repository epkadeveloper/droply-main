"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { button } from "@/components/ui/button";
import { appError } from "@/lib/utils/errors";
import { parseJoinInput } from "@/lib/validation/join";

export function JoinForm() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const id = useId();

  return (
    <form
      noValidate
      className="w-full text-left"
      onSubmit={(event) => {
        event.preventDefault();
        const ref = parseJoinInput(value);
        if (!ref) return setInvalid(true);
        router.push(`/share/${"roomId" in ref ? ref.roomId : ref.code}`);
      }}
    >
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        Enter room code or sharing link
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id={id}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
          }}
          placeholder="ABCD-2345"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-surface px-3 font-mono text-base placeholder:text-muted/70"
        />
        <button type="submit" className={button("primary", "shrink-0")}>
          Join <ArrowRight aria-hidden className="size-4" />
        </button>
      </div>
      {invalid && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-danger">
          {appError("invalid_code").message}
        </p>
      )}
    </form>
  );
}
