import type { CSSProperties, ReactNode } from 'react';
import { Stack, Text } from '@mantine/core';
import { FONT_SIZE } from '../../utils/typography';

/** What a view shows while it has nothing to show, centred in its space. */
export function EmptyState({ children, height = '100%', style }: {
  children: ReactNode;
  height?: number | string;
  style?: CSSProperties;
}) {
  return (
    <Stack align="center" justify="center" h={height} px="sm" style={{ minHeight: 60, ...style }}>
      <Text c="dimmed" ta="center" style={{ fontSize: FONT_SIZE.label }}>{children}</Text>
    </Stack>
  );
}
