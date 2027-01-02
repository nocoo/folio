import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { toast } from '@nocoo/basalt';
import type { CurationSummary, EntityType } from '../api/types';
import {
  type CurationController,
  emptyCurationSummary,
} from '../viewmodels/curationViewModel';

const CurationContext = createContext<CurationController | null>(null);

export function CurationProvider({
  controller,
  children,
}: {
  controller: CurationController;
  children: ReactNode;
}) {
  return (
    <CurationContext.Provider value={controller}>
      {children}
    </CurationContext.Provider>
  );
}

export function useCurationController() {
  return useContext(CurationContext);
}

export function useCurationSummary(): CurationSummary {
  const controller = useContext(CurationContext);
  const [summary, setSummary] = useState<CurationSummary>(() =>
    controller ? controller.summary : emptyCurationSummary(),
  );

  useEffect(() => {
    if (!controller) return;
    setSummary(controller.summary);
    return controller.subscribe(() => setSummary({ ...controller.summary }));
  }, [controller]);

  return summary;
}

export function useCurationItem(
  kind: EntityType,
  id: string,
  initialLiked = false,
  initialMarked = false,
  initialNote: string | null = null,
) {
  const controller = useContext(CurationContext);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!controller) return;
    return controller.subscribe(() => setTick((t) => t + 1));
  }, [controller]);

  const liked = controller
    ? controller.isActive('like', kind, id, initialLiked)
    : initialLiked;
  const marked = controller
    ? controller.isActive('mark', kind, id, initialMarked)
    : initialMarked;
  const note = controller
    ? controller.getNote(kind, id, initialNote)
    : (initialNote ?? null);

  const toggleLike = useCallback(() => {
    if (!controller) return;
    void controller
      .toggle('like', kind, id, liked)
      .catch((e: Error) => toast(e.message || 'Failed to update favorite'));
  }, [controller, kind, id, liked]);

  const toggleMark = useCallback(() => {
    if (!controller) return;
    void controller
      .toggle('mark', kind, id, marked)
      .catch((e: Error) => toast(e.message || 'Failed to update bookmark'));
  }, [controller, kind, id, marked]);

  const saveNote = useCallback(
    async (nextNote: string | null) => {
      if (!controller) return;
      try {
        await controller.saveNote(kind, id, nextNote);
        toast.success(
          nextNote?.trim() ? 'Bookmark note saved' : 'Bookmark note cleared',
        );
      } catch (e) {
        toast((e as Error).message || 'Failed to save bookmark note');
      }
    },
    [controller, kind, id],
  );

  return { liked, marked, note, toggleLike, toggleMark, saveNote };
}
