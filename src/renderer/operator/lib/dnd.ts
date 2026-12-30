import type { Announcements, DndContextProps, UniqueIdentifier } from '@dnd-kit/core';
import { t } from '@shared/i18n';

export const sortableRole = () => ({ roleDescription: t('movable') });

/** What a screen reader hears while something is dragged with the keyboard. Positions count from one. */
export function dragSpeech(ids: UniqueIdentifier[]): NonNullable<DndContextProps['accessibility']> {
  const place = (id: UniqueIdentifier | undefined) => ({ n: id === undefined ? 0 : ids.indexOf(id) + 1, total: ids.length });
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('Picked up number {n} of {total}.', place(active.id)),
    onDragOver: ({ over }) => (over ? t('Now at place {n} of {total}.', place(over.id)) : t('Not over the list.')),
    onDragEnd: ({ over }) => (over ? t('Put down at place {n} of {total}.', place(over.id)) : t('Put back where it was.')),
    onDragCancel: () => t('Put back where it was.'),
  };
  return { announcements, screenReaderInstructions: { draggable: t('Press Space to pick this up, the arrow keys to move it, Space again to put it down, or Escape to leave it where it was.') } };
}
