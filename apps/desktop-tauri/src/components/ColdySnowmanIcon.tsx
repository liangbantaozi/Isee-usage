/**
 * Coldy flight-cap badge for the IseeUsage panel and settings.
 */
export function ColdySnowmanIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      {/* Snow body and face */}
      <path
        d="M7 16.4C5.5 17.4 4.9 19.6 6.2 20.9C7.5 22.3 11.8 22.5 15.5 21.7C17.9 21.2 19.3 19.8 18.3 18L15.6 15.9Z"
        fill="#B5CBDC"
      />
      <path
        d="M8.1 16.7C6.6 17.6 6.4 19.4 7.4 20.1C9.1 21.5 14.9 20.9 16.2 19.5C17 18.6 15.8 17.6 14.9 17.1Z"
        fill="#ECF6FA"
      />
      <path
        d="M4.7 9.1C5.7 5.8 9.2 4.8 13.7 5.6C18.5 6.4 20.2 9.1 19.6 13.4C19 17.5 16.4 19 12.2 18.5C7.4 18 3.6 15.8 4.7 9.1Z"
        fill="#D3E4EE"
        stroke="#849BAE"
        strokeWidth="0.65"
      />
      <path
        d="M5.9 9.4C7 6.7 9.3 6.1 13.7 6.8C17.6 7.5 18.8 9.7 18.2 13.2C17.7 16.7 15.7 17.5 12.1 17.1C7.7 16.6 5.2 14.8 5.9 9.4Z"
        fill="#F4FAFC"
      />

      {/* The black button and blue lens stay distinct at small sizes. */}
      <circle cx="8.7" cy="11.5" r="1.66" fill="#222C39" />
      <path d="M8 10.9L9.4 12" stroke="#8A98A5" strokeWidth="0.45" strokeLinecap="round" />
      <circle cx="14.7" cy="12.7" r="2.48" fill="#364D63" />
      <circle cx="14.7" cy="12.7" r="1.91" fill="#178DD3" />
      <circle cx="14.7" cy="12.7" r="1.33" fill="#4FC9FC" />
      <circle cx="14.15" cy="12.05" r="0.49" fill="#F4FAFC" />
      <path
        d="M10.5 13.4C10.7 14.1 11.3 14.5 11.9 14.2"
        stroke="#364D63"
        strokeWidth="0.62"
        strokeLinecap="round"
      />

      {/* Wide scarf panels read as stripes in the Windows icon. */}
      <path d="M14.5 17.2L17.8 17.3L18.5 21.8L16.2 22.1Z" fill="#AC4839" />
      <path d="M15.3 19.1L18.2 18.8L18.35 19.8L15.7 20.2Z" fill="#EBD6B9" />
      <path
        d="M5.6 14.1C9.2 16 13.6 16.5 18.5 15.4L18.6 18.3C13.5 20 8.9 19.4 4.9 17.3Z"
        fill="#EBD6B9"
        stroke="#907760"
        strokeWidth="0.42"
        strokeLinejoin="round"
      />
      <path d="M6.6 14.8L8.4 15.4L7.6 18.3L5.9 17.6ZM10.8 16L12.5 16.2L12.2 19.1L10.4 18.9Z" fill="#326B62" />
      <path d="M14.5 16.1L16.3 15.9L16.5 18.7L14.7 19Z" fill="#AC4839" />

      {/* Flight cap with a warm rim and an asymmetric ear flap. */}
      <path
        d="M3.4 8.8C4.2 4.3 8.2 1.5 12.7 1.9C17.6 2.3 20.6 5.3 20.9 9.7C21 11.2 20.7 12.8 20.4 14.2C20.3 14.9 20.6 15.7 21 16.5C19.8 17 18.7 16.5 18.3 15.6C17.8 14.5 18.4 12.5 18 11.5C17.2 9.5 13.4 8 10.2 7.8C7.3 7.6 5.7 8.3 4.4 10.1C3.7 11 2.8 10.7 2.3 9.9C2.9 9.7 3.3 9.3 3.4 8.8Z"
        fill="#353C47"
        stroke="#CA8E55"
        strokeWidth="0.78"
        strokeLinejoin="round"
      />
      <path
        d="M5.3 6.1C7.3 3.5 9.9 2.6 12.8 2.8C15.7 3.1 17.8 4.4 19.1 6.5C16.5 5 13.5 4.6 10.8 4.9C8.5 5.1 6.6 5.5 5.3 6.1Z"
        fill="#505866"
      />
      <path
        d="M15.2 2.9C14.7 4.8 13.9 6.4 12.5 8.1M17.1 3.8C16.7 5.7 15.8 7.4 14.5 8.7"
        stroke="#BD8554"
        strokeWidth="0.45"
        strokeLinecap="round"
      />
    </svg>
  );
}
