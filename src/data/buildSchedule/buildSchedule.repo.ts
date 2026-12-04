import { createCrudBackend } from '@/data/_backend/crudBackend';
import { buildScheduleSchema, type BuildSchedule } from '@/domain/buildSchedule/schema';

/** 구축 일정 저장소 — `buildSchedules` 컬렉션만 읽고 쓴다. */
const backend = createCrudBackend<BuildSchedule>({
  coll: 'buildSchedules',
  parse: (raw) => {
    const p = buildScheduleSchema.safeParse(raw);
    return p.success ? p.data : null;
  },
  idOf: (x) => x.id,
  seed: [],
});

export const buildScheduleRepo = {
  list: () => backend.loadAll(),
  async save({ item, isNew, actorId }: { item: BuildSchedule; isNew: boolean; actorId: string }): Promise<BuildSchedule> {
    const now = new Date().toISOString();
    const next: BuildSchedule = {
      ...item,
      content: item.content.trim(),
      note: item.note.trim(),
      ...(isNew ? { createdBy: actorId, createdAt: now } : {}),
      updatedBy: actorId,
      updatedAt: now,
    };
    if (isNew) await backend.insert(next);
    else await backend.save(next);
    return next;
  },
  remove: (id: string) => backend.remove(id),
};
