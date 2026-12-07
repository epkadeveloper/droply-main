export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight">
      <svg aria-hidden viewBox="0 0 32 32" className="size-8">
        <rect width="32" height="32" rx="9" className="fill-accent" />
        <path d="M16 6c4 4.6 7 8.3 7 12.2a7 7 0 1 1-14 0C9 14.3 12 10.6 16 6Z" fill="#fff" />
        <path d="M16 22v-7m-3 3 3-3 3 3" fill="none" stroke="#5546e8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      DROPly
    </span>
  );
}
