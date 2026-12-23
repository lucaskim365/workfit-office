import { useAuth } from '@/app/auth/AuthProvider';
import { usePermission } from '@/features/auth/usePermission';
import { newBizCategoryId, type BizCategory } from '@/domain/company/masters';
import { useBizCategories, useSaveBizCategory } from '@/features/company/useCompanies';
import { MasterListView } from './MasterListView';

/** 관리자 콘솔 › 회사·운영 › 사업구분 — 사업 종류(부처협업·제조AI…), 두 단계(부처협업 › K방산). 기준정보. 구축 일정·메신저 과제방이 이 목록을 쓴다. */
export default function BizCategoryScreen() {
  const { canAction } = usePermission();
  const { user } = useAuth();
  const { data = [], isLoading } = useBizCategories();
  const save = useSaveBizCategory();
  return (
    <MasterListView<BizCategory>
      head={
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">사업구분</h1>
          <p className="mt-0.5 text-xs text-ink3">회사·운영 / 사업구분</p>
        </div>
      }
      label="사업구분"
      rows={data}
      isLoading={isLoading}
      canEdit={canAction('S_ADM_BIZ_CATEGORY', 'update')}
      withChildren
      withShort
      newRow={(order, parentId) => ({ id: newBizCategoryId(), name: '', parentId, shortName: '', order, use: true, note: '', createdBy: '', createdAt: '', updatedBy: '', updatedAt: '' })}
      onSave={({ item, isNew }) => save.mutateAsync({ item, isNew, actorId: user?.id ?? '' })}
    />
  );
}
