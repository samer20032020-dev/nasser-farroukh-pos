import React, { useEffect, useRef, useState } from 'react';
import { normalizeDecimalText } from '../../shared/formatters';

export interface DecimalInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'defaultValue'> {
  value: number | string;
  onChangeValue?: (num: number) => void;
  onChangeText?: (text: string) => void;
  integerOnly?: boolean;
  defaultEmptyValue?: number;
  allowEmpty?: boolean;
  minValue?: number;
  maxValue?: number;
}

function toExternalString(value: number | string): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  return value ?? '';
}

export const DecimalInput: React.FC<DecimalInputProps> = ({
  value,
  onChangeValue,
  onChangeText,
  integerOnly = false,
  defaultEmptyValue = 0,
  allowEmpty = false,
  minValue,
  maxValue,
  onFocus,
  onBlur,
  className = '',
  ...rest
}) => {
  const externalStr = toExternalString(value);
  const [draft, setDraft] = useState<string>(externalStr);
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(externalStr);
    }
  }, [externalStr]);

  const clampNum = (n: number): number => {
    let res = Number.isFinite(n) ? n : defaultEmptyValue;
    if (minValue !== undefined && res < minValue) res = minValue;
    if (maxValue !== undefined && res > maxValue) res = maxValue;
    return res;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const clean = normalizeDecimalText(e.target.value, integerOnly);
    setDraft(clean);
    onChangeText?.(clean);

    if (onChangeValue) {
      if (clean === '' || clean === '.') {
        onChangeValue(clampNum(defaultEmptyValue));
      } else {
        const parsed = Number(clean);
        if (Number.isFinite(parsed)) {
          onChangeValue(parsed);
        }
      }
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    focusedRef.current = true;
    if (draft === '0') {
      e.currentTarget.select();
    }
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    focusedRef.current = false;
    const clean = normalizeDecimalText(draft, integerOnly);

    if ((clean === '' || clean === '.') && allowEmpty) {
      setDraft('');
      onChangeText?.('');
      onChangeValue?.(clampNum(defaultEmptyValue));
    } else {
      const rawNum = clean === '' || clean === '.' ? defaultEmptyValue : Number(clean);
      const finalNum = clampNum(rawNum);
      const formatted = String(finalNum);
      setDraft(formatted);
      onChangeText?.(formatted);
      onChangeValue?.(finalNum);
    }

    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={integerOnly ? 'numeric' : 'decimal'}
      dir="ltr"
      value={draft}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={className}
    />
  );
};
