import React from 'react';

interface SeloVoiceIconProps {
  className?: string;
  strokeWidth?: number;
}

/**
 * Símbolo proprietário de Voz do Selo (onda vocal selada, sem ícone de telefone comum).
 */
export const SeloVoiceIcon: React.FC<SeloVoiceIconProps> = ({
  className = 'w-4 h-4',
  strokeWidth = 2,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M4 10.5V13.5"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
    />
    <path
      d="M8 7V17"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
    />
    <path
      d="M12 3.75V20.25"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
    />
    <path
      d="M16 7V17"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
    />
    <path
      d="M20 10.5V13.5"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Símbolo de Voz do Selo com traço diagonal vermelho no meio para encerrar/recusar chamada.
 */
export const SeloVoiceOffIcon: React.FC<SeloVoiceIconProps> = ({
  className = 'w-4 h-4',
  strokeWidth = 2,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M4 10.5V13.5"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      opacity={0.72}
    />
    <path
      d="M8 7V17"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      opacity={0.72}
    />
    <path
      d="M12 3.75V20.25"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      opacity={0.72}
    />
    <path
      d="M16 7V17"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      opacity={0.72}
    />
    <path
      d="M20 10.5V13.5"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      opacity={0.72}
    />
    <line
      x1="4.25"
      y1="19.75"
      x2="19.75"
      y2="4.25"
      stroke="#EF4444"
      strokeWidth={2.5}
      strokeLinecap="round"
    />
  </svg>
);
