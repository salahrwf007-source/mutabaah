import React from 'react';

/**
 * UthmanicHafs_v12.otf renders Arabic-Indic digits (٠-٩) inside Quranic ayah
 * separator circles. Wrapping non-ayah parenthetical years or Arabic-Indic
 * digit sequences in `.font-arabic-plain` (Amiri) keeps authentic Arabic
 * numerals clean without any verse-end circle.
 */
export function renderArabicWithPlainDigits(text: string): React.ReactNode {
  if (!/[٠-٩]/.test(text)) {
    return text;
  }

  const parts = text.split(/(\([^)]*[٠-٩]+[^)]*\)|[٠-٩]+)/g);
  return parts.map((part, index) => {
    if (!part) return null;
    if (/[٠-٩]/.test(part)) {
      return (
        <span key={index} className="font-arabic-plain font-normal">
          {part}
        </span>
      );
    }
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}
