import { useUserLockoutGuard } from '@/features/authz/useUserLockoutGuard';
import { useAuthz } from '@/features/authz/useAuthz';
import { useState, useMemo, Fragment, type ReactNode } from 'react';
import { Search, Plus, X, AlertTriangle } from 'lucide-react';
import { useUsers } from '@/features/user/useUsers';
import { useEmployeeProfiles, useUpsertEmployeeProfile } from '@/features/employeeProfile/useEmployeeProfiles';
import type { User } from '@/domain/user/schema';
import RetireModal from './RetireModal';
import { useDepartments } from '@/features/department/useDepartments';
import { usePositions } from '@/features/position/usePositions';
import { useJobTitles } from '@/features/jobTitle/useJobTitles';
import type { EmploymentStatus } from '@/domain/employee/schema';
import { GwHead } from '@/modules/gw/_gw';
import { describeBirthday } from '@/domain/birthday/engine';
import { calendarToday } from '@/domain/calendarEvent/calendarDate';
import { Button } from '@/shared/ui/Button';
import {
  DEPARTMENT_MEMBERS_KEY,
  useDepartmentMembers,
  useUpsertDepartmentMember,
  useRemoveDepartmentMember,
} from '@/features/departmentMember/useDepartmentMembers';
import {
  isCommitteeDept,
  sanitizeJobTitle,
  makeDepartmentMemberId,
} from '@/domain/departmentMember/engine';
import { useQueryClient } from '@tanstack/react-query';
import type { Department } from '@/domain/department/schema';
import { isDeptHeadTitle, releaseDeptHeadOnLeave, syncDeptHeadFromTitle } from '@/data/orgSync/orgSync';
import { chatRoomRepo } from '@/data/chatRoom/chatRoom.repo';
import { appendSystemMessage } from '@/data/chatMessage/systemMessage';
import { CHAT_ROOMS_KEY } from '@/features/chat/useChatRooms';
import { DateInput } from '@/shared/ui/form/DateInput';
import { getAvatarStyle, initialOf } from '@/features/user/avatarStyle';
import { UserPhoto } from '@/features/user/UserPhoto';

/**
 * 인명관리 — 두 모드로 쓴다.
 * - view(업무 화면 그룹웨어 › 인명관리): 연락처·소속 조회 전용. 개인 신상 정보는 보이지 않는다.
 * - manage(관리자 콘솔 › 구성원·조직 › 인사 정보): 신규 발령·정보 수정·겸직·퇴직 처리, 개인 신상 정보.
 * 인사 기록(employeeProfiles)을 다룬다 — 로그인 계정(users)은 콘솔 '사용자 관리'.
 */
export default function EmployeeScreen({ mode = 'view' }: { mode?: 'view' | 'manage' }) {
  const { canManage } = useAuthz();
  const lockoutOk = useUserLockoutGuard();
  const manageMode = mode === 'manage';
  const isAdmin = manageMode && canManage('admin.people.manage');
  /** 개인 신상(주민등록번호·주소 등)은 콘솔 인사 정보에서만 */
  const canSeePersonal = manageMode && canManage('admin.people.view');
  const { data: users = [], isLoading: isUsersLoading } = useUsers();
  const { data: employeeProfiles = [] } = useEmployeeProfiles();
  const { data: departments = [] } = useDepartments();
  const { data: positions = [] } = usePositions();
  const { data: jobTitles = [] } = useJobTitles();
  const upsertEmployeeProfile = useUpsertEmployeeProfile();
  const { data: departmentMembers = [] } = useDepartmentMembers();
  const upsertDeptMember = useUpsertDepartmentMember();
  const removeDeptMember = useRemoveDepartmentMember();
  const qc = useQueryClient();

  /**
   * 부서장 직책으로 발령하면 그 부서의 부서장도 바뀐다(부서/조직관리와 같은 기록) — 다른 사람이 부서장이면 먼저 묻는다.
   * 위원회·부서장 직책이 아니면 묻지 않는다.
   */
  const confirmDeptHeadChange = (userId: string, dept: Department | undefined, title: string) => {
    if (!dept || isCommitteeDept(dept) || !isDeptHeadTitle(title) || !dept.headUserId || dept.headUserId === userId) return true;
    const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? id;
    return window.confirm(
      `'${dept.name}' 부서장이 ${nameOf(dept.headUserId)}에서 ${nameOf(userId)}(으)로 바뀝니다.\n${nameOf(dept.headUserId)}은(는) '${dept.name}' 부서장 직책에서 내려갑니다. 진행할까요?`,
    );
  };
  /**
   * 본직 부서 발령 시 그 부서 단체방에 초대한다. 이전 부서방에서는 빼지 않는다(나가기는 본인이 한다).
   * 메신저 쪽 실패가 인사 저장을 실패로 보이게 하지 않도록 경고만 남긴다.
   */
  const joinDeptRoom = async (userId: string, dept: Department) => {
    try {
      const roomId = await chatRoomRepo.addMemberToDeptRoom(dept.id, userId);
      if (!roomId) return;
      await appendSystemMessage(roomId, `부서 발령으로 ${users.find((u) => u.id === userId)?.name ?? userId}님이 초대되었습니다`);
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
    } catch (e) {
      console.warn('부서방 초대 실패:', (e as Error)?.message || e);
    }
  };
  /** 부서장 연동 뒤 부서·사람 화면이 새 값을 읽게 한다. */
  const refreshOrg = () => {
    for (const key of ['departments', 'employeeProfiles', 'users', DEPARTMENT_MEMBERS_KEY]) qc.invalidateQueries({ queryKey: [key] });
  };

  // 필터 및 검색 상태
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [posFilter, setPosFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('ACTIVE'); // 기본 재직자만 보기
  const [attendanceTargetFilter, setAttendanceTargetFilter] = useState<'all' | 'target' | 'excluded'>('all'); // 근태관리 대상 필터

  // 상세 보기 및 편집 대상
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  // 퇴직 처리 대상 — 사용자 관리에서 하던 퇴사 절차를 여기서 한다(2026-10-15)
  const [retiring, setRetiring] = useState<User | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // 겸직 등록 폼 상태
  const [newConcDeptId, setNewConcDeptId] = useState('');
  const [newConcJobTitle, setNewConcJobTitle] = useState('팀원');

  // 신규 등록 폼 상태 (사용자 관리 연동)
  const [selectedCreateUserId, setSelectedCreateUserId] = useState('');
  const [newEmpNo, setNewEmpNo] = useState('');
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpDept, setNewEmpDept] = useState('');
  const [newEmpPos, setNewEmpPos] = useState('');
  const [newEmpDuty, setNewEmpDuty] = useState('');
  const [newEmpEmail, setNewEmpEmail] = useState('');
  const [newEmpPhone, setNewEmpPhone] = useState('');
  const [newEmpHireDate, setNewEmpHireDate] = useState('');
  const [newEmpRrn, setNewEmpRrn] = useState('');
  const [newEmpAddress, setNewEmpAddress] = useState('');
  const [newEmpPersonalEmail, setNewEmpPersonalEmail] = useState('');
  const [newEmpEmergencyPhone, setNewEmpEmergencyPhone] = useState('');
  const [newEmpEducation, setNewEmpEducation] = useState('');
  const [newEmpIsAttendanceTarget, setNewEmpIsAttendanceTarget] = useState(true);

  // 발령 대상 계정 선택 핸들러
  const handleSelectCreateUser = (userId: string) => {
    setSelectedCreateUserId(userId);
    const u = users.find((user) => user.id === userId);
    if (!u) {
      setNewEmpNo('');
      setNewEmpName('');
      setNewEmpEmail('');
      setNewEmpIsAttendanceTarget(true);
      return;
    }
    const targetDeptName = u.dept && u.dept !== '미지정' ? u.dept : departments[0]?.name || '인사지원팀';
    const targetDeptObj = departments.find((d) => d.name === targetDeptName);
    const isComm = isCommitteeDept(targetDeptObj || targetDeptName);

    setNewEmpNo(u.empNo);
    setNewEmpName(u.name);
    setNewEmpEmail(u.email);
    setNewEmpDept(targetDeptName);
    setNewEmpPos(u.position && u.position !== '사원' ? u.position : positions[0]?.name || '사원');
    setNewEmpDuty(isComm ? '' : (u.jobTitle || '팀원'));
    setNewEmpPhone((u as any).phone || '');
    setNewEmpHireDate((u as any).hireDate || '');
    setNewEmpRrn((u as any).rrn || '');
    setNewEmpAddress((u as any).address || '');
    setNewEmpPersonalEmail((u as any).personalEmail || '');
    setNewEmpEmergencyPhone((u as any).emergencyPhone || '');
    setNewEmpEducation((u as any).education || '');
    setNewEmpIsAttendanceTarget(true);
  };

  // 정보 수정 폼 상태
  const [editEmpName, setEditEmpName] = useState('');
  const [editEmpDept, setEditEmpDept] = useState('');
  const [editEmpPos, setEditEmpPos] = useState('');
  const [editEmpDuty, setEditEmpDuty] = useState('');
  const [editEmpEmail, setEditEmpEmail] = useState('');
  const [editEmpPhone, setEditEmpPhone] = useState('');
  const [editEmpHireDate, setEditEmpHireDate] = useState('');
  const [editEmpStatus, setEditEmpStatus] = useState<EmploymentStatus>('ACTIVE');
  const [editEmpIsAttendanceTarget, setEditEmpIsAttendanceTarget] = useState(true);
  const [editEmpRrn, setEditEmpRrn] = useState('');
  const [editEmpBirthDate, setEditEmpBirthDate] = useState('');
  const [editEmpBirthLunar, setEditEmpBirthLunar] = useState(false);
  const [editEmpBirthdayPublic, setEditEmpBirthdayPublic] = useState(true);
  const [editEmpGender, setEditEmpGender] = useState('');
  const [editEmpAddress, setEditEmpAddress] = useState('');
  const [editEmpPersonalEmail, setEditEmpPersonalEmail] = useState('');
  const [editEmpEmergencyPhone, setEditEmpEmergencyPhone] = useState('');
  const [editEmpEducation, setEditEmpEducation] = useState('');

  // 상세 보기 Drawer 내의 탭 상태 ('work': 인사/소속 | 'personal': 개인/신상)
  const [showRrn, setShowRrn] = useState(false);


  // DB employeeProfiles 목록을 임직원 인터페이스로 어댑팅 (users 컬렉션과 매핑 및 폴백)
  const employees = useMemo(() => {
    const profileMap = new Map(employeeProfiles.map((p) => [p.userId || p.id, p]));

    return users.map((u) => {
      const p = profileMap.get(u.id);
      const isRetired = u.status === '미사용' || Boolean(u.resignedAt) || p?.status === 'RETIRED';
      const isPending = !isRetired && (!u.dept || u.dept === '미지정' || u.dept === '발령대기');
      const employmentStatus: EmploymentStatus = isRetired
        ? 'RETIRED'
        : p?.status || (u.status === '사용' ? 'ACTIVE' : u.status === '잠금' ? 'LEAVE' : 'RETIRED');

      // 근태 관리 대상 여부 판정 (프로필 설정값 반영, 기본값: true)
      const isAttendanceTarget = p?.isAttendanceTarget !== undefined ? Boolean(p.isAttendanceTarget) : true;

      return {
        id: p?.id || u.id,
        employeeNo: p?.empNo || u.empNo || u.id,
        name: p?.name || u.name,
        userId: u.id,
        dept: p?.dept || u.dept || '미지정',
        position: p?.position || u.position || '사원',
        duty: p?.jobTitle || u.jobTitle || '팀원',
        email: u.email || '',
        phone: p?.phone || (u as any).phone || '',
        profileImage: u.photoUrl || '',
        hireDate: p?.hireDate || (u as any).hireDate || '',
        /** 퇴직 일자(YYYY-MM-DD) — 퇴직 처리 때 계정에 기록된 날짜 */
        resignDate: u.resignedAt ? u.resignedAt.slice(0, 10) : '',
        employmentStatus,
        isPending,
        isAttendanceTarget,
        rrn: p?.rrn || (u as any).rrn || '',
        address: p?.address || (u as any).address || '',
        personalEmail: p?.personalEmail || (u as any).personalEmail || '',
        emergencyPhone: p?.emergencyPhone || (u as any).emergencyPhone || '',
        education: p?.education || (u as any).education || '',
        gender: p?.gender || (u as any).gender || '',
        birthDate: p?.birthDate || (u as any).birthDate || '',
        birthLunar: p?.birthLunar ?? false,
        birthdayPublic: p?.birthdayPublic ?? true,
      };
    });
  }, [employeeProfiles, users]);

  // 고유 소속 부서 목록 추출 (실제 부서 마스터 + 유저 부서)
  const allDepts = useMemo(() => {
    const set = new Set<string>();
    departments.forEach((d) => set.add(d.name));
    users.forEach((u) => {
      if (u.dept && u.dept !== '미지정') set.add(u.dept);
    });
    return Array.from(set);
  }, [departments, users]);

  // 고유 직급 목록 추출
  const allPositions = useMemo(() => {
    const set = new Set<string>();
    positions.forEach((p) => set.add(p.name));
    users.forEach((u) => {
      if (u.position) set.add(u.position);
    });
    return Array.from(set);
  }, [positions, users]);

  // 고유 직책 목록 추출
  const allJobTitles = useMemo(() => {
    const set = new Set<string>(['팀원', '파트장', '팀장', '본부장', '위원장']);
    jobTitles.forEach((j) => set.add(j.name));
    return Array.from(set);
  }, [jobTitles]);

  // 발령 대기 중인 계정 (부서 미지정 등)
  const unassignedUsers = useMemo(() => {
    return users.filter((u) => !u.dept || u.dept === '미지정');
  }, [users]);

  // 선택된 상세 사원 객체
  const selectedEmp = useMemo(() => {
    return employees.find((e) => e.id === selectedUserId || e.userId === selectedUserId) || null;
  }, [employees, selectedUserId]);

  // 선택된 사원의 부서 소속 목록 (본직 + 겸직)
  const selectedEmpMembers = useMemo(() => {
    if (!selectedEmp) return [];
    const list = departmentMembers.filter((m) => m.userId === selectedEmp.userId);
    if (list.length > 0) return list;
    return [
      {
        id: `fallback-${selectedEmp.userId}`,
        userId: selectedEmp.userId,
        deptId: 'dept-default',
        deptName: selectedEmp.dept,
        isPrimary: true,
        jobTitle: selectedEmp.duty,
        order: 1,
        assignedAt: '',
      },
    ];
  }, [departmentMembers, selectedEmp]);

  // 재직 상태별 카운트 계산
  const statusCounts = useMemo(() => {
    let total = employees.length;
    let active = 0;
    let retired = 0;
    let pending = 0;
    let leave = 0;

    for (const e of employees) {
      if (e.employmentStatus === 'RETIRED') retired++;
      else if (e.isPending) pending++;
      else if (e.employmentStatus === 'LEAVE') leave++;
      else active++;
    }

    return { total, active, retired, pending, leave };
  }, [employees]);

  // 근태관리 대상 여부별 카운트 계산
  const attendanceCounts = useMemo(() => {
    let target = 0;
    let excluded = 0;

    for (const e of employees) {
      if (e.isAttendanceTarget) target++;
      else excluded++;
    }

    return { total: employees.length, target, excluded };
  }, [employees]);

  // 필터링된 임직원 리스트
  const filteredEmployees = useMemo(() => {
    const list = employees.filter((e) => {
      const matchDept = deptFilter === 'all' || e.dept === deptFilter;
      const matchPos = posFilter === 'all' || e.position === posFilter;

      let matchStatus = true;
      if (statusFilter === 'ACTIVE') {
        matchStatus = e.employmentStatus === 'ACTIVE' && !e.isPending;
      } else if (statusFilter === 'RETIRED') {
        matchStatus = e.employmentStatus === 'RETIRED';
      } else if (statusFilter === 'PENDING') {
        matchStatus = Boolean(e.isPending);
      } else if (statusFilter === 'LEAVE') {
        matchStatus = e.employmentStatus === 'LEAVE';
      } else if (statusFilter === 'all') {
        matchStatus = true;
      }

      let matchAttendance = true;
      if (attendanceTargetFilter === 'target') {
        matchAttendance = Boolean(e.isAttendanceTarget);
      } else if (attendanceTargetFilter === 'excluded') {
        matchAttendance = !e.isAttendanceTarget;
      }

      const q = searchQuery.trim().toLowerCase();
      const matchQuery =
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.employeeNo.toLowerCase().includes(q) ||
        (e.email && e.email.toLowerCase().includes(q)) ||
        (e.personalEmail && e.personalEmail.toLowerCase().includes(q));

      return matchDept && matchPos && matchStatus && matchAttendance && matchQuery;
    });
    // 퇴사자는 맨 아래로 모은다(전체 탭에서 따로 묶어 보여 줌) — 나머지 순서는 그대로
    return [
      ...list.filter((e) => e.employmentStatus !== 'RETIRED'),
      ...list.filter((e) => e.employmentStatus === 'RETIRED'),
    ];
  }, [employees, deptFilter, posFilter, statusFilter, attendanceTargetFilter, searchQuery]);

  const parseRrnInfo = (rrnVal: string) => {
    const cleaned = rrnVal.replace(/[^0-9]/g, '');
    if (cleaned.length < 7) return { gender: '', birthDate: '' };
    const birthPart = cleaned.substring(0, 6);
    const genderDigit = cleaned.charAt(6);

    let gender = '';
    if (['1', '3', '5'].includes(genderDigit)) gender = '남성';
    else if (['2', '4', '6'].includes(genderDigit)) gender = '여성';

    let yearPrefix = '19';
    if (['3', '4'].includes(genderDigit)) yearPrefix = '20';
    else if (['5', '6'].includes(genderDigit)) yearPrefix = '19';

    const birthDate = `${yearPrefix}${birthPart.substring(0, 2)}-${birthPart.substring(2, 4)}-${birthPart.substring(4, 6)}`;
    return { gender, birthDate };
  };

  // 1. 임직원 인사 발령 제출 (신규 employeeProfiles & departmentMembers 연동)
  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCreateUserId) {
      alert('사용자 관리에서 등록된 계정을 먼저 선택해 주세요.');
      return;
    }

    const targetUser = users.find((u) => u.id === selectedCreateUserId);
    if (!targetUser) return;

    let gender = '';
    let birthDate = '';
    if (newEmpRrn) {
      const parsed = parseRrnInfo(newEmpRrn);
      gender = parsed.gender;
      birthDate = parsed.birthDate;
    }

    const targetDeptName = newEmpDept || departments[0]?.name || '인사지원팀';
    const targetDept = departments.find((d) => d.name === targetDeptName) || departments[0];
    const deptId = targetDept?.id || 'dept_default';
    const finalDuty = sanitizeJobTitle(targetDept, newEmpDuty || '팀원');
    if (!confirmDeptHeadChange(targetUser.id, targetDept, finalDuty)) return;
    if (!lockoutOk({ changed: [{ ...targetUser, dept: targetDept?.name ?? targetDeptName }] })) return;

    try {
      await upsertEmployeeProfile.mutateAsync({
        id: targetUser.id,
        // 업무 이메일은 계정(users)에 있다 — 바꿨을 때만 넘긴다
        email: newEmpEmail.trim() && newEmpEmail.trim() !== targetUser.email ? newEmpEmail.trim() : undefined,
        values: {
          userId: targetUser.id,
          empNo: targetUser.empNo,
          name: targetUser.name,
          dept: targetDeptName,
          position: newEmpPos || positions[0]?.name || '사원',
          jobTitle: finalDuty,
          status: 'ACTIVE',
          isAttendanceTarget: newEmpIsAttendanceTarget,
          phone: newEmpPhone.trim(),
          hireDate: newEmpHireDate,
          rrn: newEmpRrn.trim(),
          birthDate,
          gender,
          address: newEmpAddress.trim(),
          personalEmail: newEmpPersonalEmail.trim(),
          emergencyPhone: newEmpEmergencyPhone.trim(),
          education: newEmpEducation.trim(),
        },
      });

      // 주 소속(본직) departmentMember 생성
      await upsertDeptMember.mutateAsync({
        id: makeDepartmentMemberId(targetUser.id, deptId),
        userId: targetUser.id,
        deptId,
        deptName: targetDept?.name || targetDeptName,
        isPrimary: true,
        jobTitle: finalDuty,
        order: 1,
        assignedAt: new Date().toISOString(),
      });
      if (targetDept) {
        try {
          await syncDeptHeadFromTitle(targetUser.id, targetDept.id, '', finalDuty);
        } finally {
          refreshOrg();
        }
        await joinDeptRoom(targetUser.id, targetDept);
      }

      setSelectedCreateUserId('');
      setNewEmpNo('');
      setNewEmpName('');
      setNewEmpEmail('');
      setNewEmpPhone('');
      setNewEmpHireDate('');
      setNewEmpRrn('');
      setNewEmpAddress('');
      setNewEmpPersonalEmail('');
      setNewEmpEmergencyPhone('');
      setNewEmpEducation('');
      setNewEmpIsAttendanceTarget(true);
      setIsCreateModalOpen(false);
      alert('임직원 인사 발령이 성공적으로 완료되었습니다.');
    } catch (err: any) {
      alert(err.message || '인사 발령 처리 중 오류가 발생했습니다.');
    }
  };

  // 2. 임직원 정보 편집 모달 활성화 및 초기값 바인딩
  const openEditModal = (emp: typeof employees[0]) => {
    setEditEmpName(emp.name);
    setEditEmpDept(emp.dept);
    setEditEmpPos(emp.position);
    setEditEmpDuty(emp.duty);
    setEditEmpEmail(emp.email || '');
    setEditEmpPhone(emp.phone || '');
    setEditEmpHireDate(emp.hireDate || '');
    setEditEmpStatus(emp.employmentStatus);
    setEditEmpIsAttendanceTarget(emp.isAttendanceTarget);
    setEditEmpRrn(emp.rrn || '');
    setEditEmpBirthDate(emp.birthDate || '');
    setEditEmpBirthLunar(emp.birthLunar);
    setEditEmpBirthdayPublic(emp.birthdayPublic);
    setEditEmpGender(emp.gender || '');
    setEditEmpAddress(emp.address || '');
    setEditEmpPersonalEmail(emp.personalEmail || '');
    setEditEmpEmergencyPhone(emp.emergencyPhone || '');
    setEditEmpEducation(emp.education || '');
    setNewConcDeptId('');
    setNewConcJobTitle('팀원');
    setIsEditModalOpen(true);
  };

  // 3. 임직원 정보 편집 저장 제출 (신규 employeeProfiles & departmentMembers 연동)
  const handleUpdateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;

    const targetUser = users.find((u) => u.id === selectedUserId);
    if (!targetUser) return;

    let gender = editEmpGender;
    let birthDate = editEmpBirthDate;
    if (editEmpRrn && (!gender || !birthDate)) {
      const parsed = parseRrnInfo(editEmpRrn);
      if (parsed.gender) gender = parsed.gender;
      if (parsed.birthDate) birthDate = parsed.birthDate;
    }

    const targetDept = departments.find((d) => d.name === editEmpDept);
    const finalDuty = sanitizeJobTitle(targetDept || editEmpDept, editEmpDuty);
    // 바꾸기 전 본직 부서·직책 — 부서장 연동(이동·강등) 판단용
    const prevProfile = employeeProfiles.find((p) => p.userId === targetUser.id || p.id === targetUser.id);
    const prevDeptId = prevProfile?.deptId ?? departmentMembers.find((m) => m.userId === targetUser.id && m.isPrimary)?.deptId ?? null;
    const prevTitle = prevProfile?.jobTitle ?? '';
    if (!confirmDeptHeadChange(targetUser.id, targetDept, finalDuty)) return;
    // 퇴직·부서·직급 변경으로 최고 관리자가 없어지지 않게
    if (!lockoutOk({ changed: [{ ...targetUser, dept: editEmpDept || '미지정', position: editEmpPos || '사원', status: editEmpStatus === 'RETIRED' ? '미사용' : targetUser.status }] })) return;

    try {
      await upsertEmployeeProfile.mutateAsync({
        id: targetUser.id,
        // 업무 이메일은 계정(users)에 있다 — 바꿨을 때만 넘긴다(전에는 입력칸만 있고 저장되지 않았다)
        email: editEmpEmail.trim() && editEmpEmail.trim() !== targetUser.email ? editEmpEmail.trim() : undefined,
        values: {
          userId: targetUser.id,
          empNo: targetUser.empNo,
          // 이름은 계정(사용자 관리) 기준
          name: targetUser.name,
          dept: editEmpDept || '미지정',
          position: editEmpPos || '사원',
          jobTitle: finalDuty,
          status: editEmpStatus,
          isAttendanceTarget: editEmpIsAttendanceTarget,
          phone: editEmpPhone.trim(),
          hireDate: editEmpHireDate,
          rrn: editEmpRrn.trim(),
          birthDate,
          birthLunar: editEmpBirthLunar,
          birthdayPublic: editEmpBirthdayPublic,
          gender,
          address: editEmpAddress.trim(),
          personalEmail: editEmpPersonalEmail.trim(),
          emergencyPhone: editEmpEmergencyPhone.trim(),
          education: editEmpEducation.trim(),
        },
      });

      // 주소속 부서가 변경된 경우 기존 주소속 레코드 갱신/대체
      if (targetDept) {
        const userMembers = departmentMembers.filter((m) => m.userId === targetUser.id);
        const prevPrimary = userMembers.find((m) => m.isPrimary);
        if (prevPrimary && prevPrimary.deptId !== targetDept.id) {
          await removeDeptMember.mutateAsync(prevPrimary.id);
        }
        await upsertDeptMember.mutateAsync({
          id: makeDepartmentMemberId(targetUser.id, targetDept.id),
          userId: targetUser.id,
          deptId: targetDept.id,
          deptName: targetDept.name,
          isPrimary: true,
          jobTitle: finalDuty,
          order: 1,
          assignedAt: prevPrimary?.assignedAt || new Date().toISOString(),
        });

        // 부서장 연동 — 다른 부서로 옮겼으면 예전 부서 부서장에서 빼고, 새 부서에서는 처음 발령처럼 본다
        try {
          const moved = !!prevDeptId && prevDeptId !== targetDept.id;
          if (moved) await releaseDeptHeadOnLeave(targetUser.id, prevDeptId);
          await syncDeptHeadFromTitle(targetUser.id, targetDept.id, moved ? '' : prevTitle, finalDuty);
        } finally {
          refreshOrg();
        }
        // 다른 부서로 옮겼거나 처음 발령이면 새 부서방에 초대(퇴직 처리 중이면 제외)
        if (prevDeptId !== targetDept.id && editEmpStatus !== 'RETIRED') await joinDeptRoom(targetUser.id, targetDept);
      }

      setIsEditModalOpen(false);
      alert('임직원 인사 및 신상 정보가 성공적으로 반영되었습니다.');
    } catch (err: any) {
      alert(err.message || '수정 중 오류가 발생했습니다.');
    }
  };

  // 겸직 부서 추가 핸들러
  const handleAddConcurrentAffiliation = async () => {
    if (!selectedUserId || !newConcDeptId) return;
    const targetDept = departments.find((d) => d.id === newConcDeptId);
    if (!targetDept) return;

    // 이미 본직 또는 겸직으로 소속되어 있는지 검증
    const existing = departmentMembers.find(
      (m) => m.userId === selectedUserId && m.deptId === targetDept.id
    );
    if (existing) {
      alert('이미 소속되어 있는 부서입니다.');
      return;
    }

    const sanitizedDuty = sanitizeJobTitle(targetDept, newConcJobTitle);
    if (!confirmDeptHeadChange(selectedUserId, targetDept, sanitizedDuty)) return;
    try {
      await upsertDeptMember.mutateAsync({
        id: makeDepartmentMemberId(selectedUserId, targetDept.id),
        userId: selectedUserId,
        deptId: targetDept.id,
        deptName: targetDept.name,
        isPrimary: false,
        jobTitle: sanitizedDuty,
        order: 99,
        assignedAt: new Date().toISOString(),
      });
      try {
        await syncDeptHeadFromTitle(selectedUserId, targetDept.id, '', sanitizedDuty);
      } finally {
        refreshOrg();
      }
      setNewConcDeptId('');
      setNewConcJobTitle('팀원');
      alert(`'${targetDept.name}' 겸직이 성공적으로 등록되었습니다.`);
    } catch (err: any) {
      alert(err.message || '겸직 등록 중 오류가 발생했습니다.');
    }
  };

  // 겸직 부서 해제 핸들러
  const handleRemoveConcurrentAffiliation = async (memberId: string, deptName: string) => {
    if (confirm(`'${deptName}' 겸직 소속을 해제하시겠습니까?`)) {
      try {
        const member = departmentMembers.find((m) => m.id === memberId);
        await removeDeptMember.mutateAsync(memberId);
        // 그 부서 부서장이었으면 부서장도 비운다
        if (member) {
          try {
            await releaseDeptHeadOnLeave(member.userId, member.deptId);
          } finally {
            refreshOrg();
          }
        }
        alert(`'${deptName}' 겸직이 해제되었습니다.`);
      } catch (err: any) {
        alert(err.message || '겸직 해제 중 오류가 발생했습니다.');
      }
    }
  };

  // 퇴사자 메신저 정리 — 퇴사자가 아직 남아 있는 부서방·단체방·공지방에서 안내 없이 뺀다(1:1 방은 그대로).
  // 퇴직 처리 때 자동으로 빠지지만, 예전에 퇴사했거나 빠뜨린 사람을 한 번에 정리한다.
  const [cleaningChat, setCleaningChat] = useState(false);
  const handleCleanupRetireeChat = async () => {
    if (cleaningChat) return;
    const retireeIds = employees.filter((e) => e.employmentStatus === 'RETIRED').map((e) => e.userId);
    setCleaningChat(true);
    try {
      const preview = await chatRoomRepo.removeMembersFromSharedRooms(retireeIds, { dryRun: true });
      if (preview.length === 0) {
        window.alert('정리할 대화방이 없습니다. 퇴사자가 남아 있는 대화방이 없습니다.');
        return;
      }
      const people = new Set(preview.flatMap((r) => r.removed)).size;
      const ok = window.confirm(
        `퇴사자 ${people}명이 남아 있는 대화방 ${preview.length}곳에서 안내 없이 내보냅니다.\n` +
          '1:1 대화방과 지난 대화 내용은 그대로 남습니다.\n\n진행할까요?',
      );
      if (!ok) return;
      const done = await chatRoomRepo.removeMembersFromSharedRooms(retireeIds);
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      window.alert(`대화방 ${done.length}곳에서 퇴사자를 정리했습니다.`);
    } catch (e) {
      window.alert(`정리하지 못했습니다: ${(e as Error)?.message || e}`);
    } finally {
      setCleaningChat(false);
    }
  };

  // 4. 퇴직 처리 — 계정 비활성화·퇴사일·상급자 재연결·푸시 토큰 제거 + 재직 상태 '퇴직'(RetireModal)
  const handleRetireEmployee = (id: string) => {
    const targetUser = users.find((u) => u.id === id);
    if (targetUser) setRetiring(targetUser);
  };

  return (
    <div className="mx-auto w-full max-w-[93.75rem] px-4 py-5 sm:px-6 sm:py-6 text-[0.75rem] text-ink">
      {/* ── 상단 헤더 영역 ── */}
      <GwHead
        icon="👥"
        name={manageMode ? '인사 정보' : '인명관리'}
        desc={manageMode ? '임직원 발령·인사 기록·개인 신상 정보를 관리하고 퇴직을 처리합니다.' : '임직원의 소속, 직급·직책, 연락처와 재직 현황을 조회합니다.'}
        right={
          isAdmin ? (
            <Button
              onClick={() => {
                setNewEmpDept(departments[0]?.name || '인사지원팀');
                setNewEmpPos(positions[0]?.name || '사원');
                setNewEmpDuty('팀원');
                setIsCreateModalOpen(true);
              }}
              variant="primary"
            >
              <Plus size={14} />
              <span>신규 임직원 등록</span>
            </Button>
          ) : undefined
        }
      />

        {/* ── 메인 콘텐츠 영역 ── */}
        <main className="mt-5 flex flex-1 flex-col gap-4 overflow-hidden rounded-xl border border-border bg-panel p-6 shadow-sm min-w-0">
        {/* ==================== A. 임직원 목록 ==================== */}
          <div className="flex flex-1 flex-col gap-4 overflow-hidden">
            {/* 상단 타이틀 및 검색바 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div>
                <h1 className="text-[0.84375rem] font-extrabold text-ink">임직원 목록</h1>
                <p className="mt-0.5 text-[0.6875rem] text-ink3">사내 직원의 직급, 직책, 재직 현황 기준정보를 파악하고 검색합니다.</p>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="이름, 사번, 업무·개인 이메일 검색"
                    className="h-8 w-56 rounded-lg border border-border bg-panel pl-3 pr-8 text-[0.6875rem] outline-none focus:border-teal placeholder:text-ink3"
                  />
                  <Search size={13} className="absolute right-2.5 top-2.5 text-ink3 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* 필터 툴바 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-panel-alt/30 p-2">
              <div className="flex flex-wrap items-center gap-3">
                {/* 재직 상태 필터 */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { key: 'all', label: '전체', count: statusCounts.total },
                    { key: 'ACTIVE', label: '재직', count: statusCounts.active },
                    { key: 'PENDING', label: '발령대기', count: statusCounts.pending },
                    { key: 'RETIRED', label: '퇴사자', count: statusCounts.retired },
                    { key: 'LEAVE', label: '휴직', count: statusCounts.leave },
                  ].map((st) => (
                    <button
                      key={st.key}
                      onClick={() => setStatusFilter(st.key)}
                      className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[0.6875rem] font-bold transition-all ${
                        statusFilter === st.key
                          ? 'bg-teal text-white shadow-2xs'
                          : 'border border-border/60 bg-panel text-ink2 hover:border-teal/50 hover:text-ink'
                      }`}
                    >
                      <span>{st.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[0.59375rem] ${
                          statusFilter === st.key ? 'bg-white/25 text-white' : 'bg-panel-alt text-ink3'
                        }`}
                      >
                        {st.count}
                      </span>
                    </button>
                  ))}
                </div>

                {/* 구분선 */}
                <div className="hidden sm:block h-4 w-px bg-border/80" />

                {/* 근태관리 대상 필터 버튼 그룹 */}
                <div className="flex items-center gap-1">
                  <span className="text-[0.6875rem] font-bold text-ink2 mr-0.5">근태관리:</span>
                  <button
                    type="button"
                    onClick={() => setAttendanceTargetFilter('all')}
                    className={`rounded-md px-2 py-1 text-[0.6875rem] font-bold transition-all ${
                      attendanceTargetFilter === 'all'
                        ? 'bg-slate-700 dark:bg-slate-300 text-white dark:text-slate-900 shadow-2xs'
                        : 'border border-border/60 bg-panel text-ink2 hover:border-border hover:text-ink'
                    }`}
                  >
                    전체
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendanceTargetFilter('target')}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 text-[0.6875rem] font-bold transition-all ${
                      attendanceTargetFilter === 'target'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'border border-border/60 bg-panel text-emerald-700 dark:text-emerald-400 hover:border-emerald-500/50'
                    }`}
                  >
                    <span>✓ 대상</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[0.59375rem] ${
                        attendanceTargetFilter === 'target' ? 'bg-white/25 text-white' : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {attendanceCounts.target}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendanceTargetFilter('excluded')}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 text-[0.6875rem] font-bold transition-all ${
                      attendanceTargetFilter === 'excluded'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'border border-border/60 bg-panel text-rose-700 dark:text-rose-400 hover:border-rose-500/50'
                    }`}
                  >
                    <span>✕ 제외</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[0.59375rem] ${
                        attendanceTargetFilter === 'excluded' ? 'bg-white/25 text-white' : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {attendanceCounts.excluded}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {isAdmin && statusFilter === 'RETIRED' && (
                  <button
                    type="button"
                    onClick={() => void handleCleanupRetireeChat()}
                    disabled={cleaningChat}
                    className="h-7.5 rounded-lg border border-border bg-panel px-2.5 text-[0.6875rem] font-bold text-ink2 hover:border-teal/50 hover:text-ink disabled:opacity-50"
                  >
                    {cleaningChat ? '확인 중…' : '메신저 대화방 정리'}
                  </button>
                )}
                <div className="flex items-center gap-1.5">
                  <span className="text-[0.6875rem] font-semibold text-ink3">소속 부서:</span>
                  <select
                    value={deptFilter}
                    onChange={(e) => setDeptFilter(e.target.value)}
                    className="h-7.5 rounded-lg border border-border bg-panel px-2 text-[0.6875rem] outline-none text-ink"
                  >
                    <option value="all">전체</option>
                    {allDepts.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[0.6875rem] font-semibold text-ink3">직급:</span>
                  <select
                    value={posFilter}
                    onChange={(e) => setPosFilter(e.target.value)}
                    className="h-7.5 rounded-lg border border-border bg-panel px-2 text-[0.6875rem] outline-none text-ink"
                  >
                    <option value="all">전체</option>
                    {allPositions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* 임직원 목록 테이블 — 표 영역이 좁으면 덜 중요한 열부터 숨긴다(상세 창에서 볼 수 있음).
                @container(inline-size 격리)라 표가 넓어도 페이지 너비를 밀어내지 않고 이 안에서만 가로 스크롤된다. */}
            <div className="@container flex-1 overflow-auto rounded-lg border border-border bg-panel">
              <table className="w-full whitespace-nowrap text-left border-collapse text-[0.71875rem]">
                <thead className="sticky top-0 z-10 border-b border-border bg-panel-alt/60 text-[0.6875rem] font-bold text-ink2 whitespace-nowrap">
                  <tr>
                    <th className="hidden @min-[64.375rem]:table-cell py-2.5 px-3 text-center w-12">사진</th>
                    <th className="py-2.5 px-3 w-28">사번</th>
                    <th className="py-2.5 px-3 w-28">이름</th>
                    <th className="py-2.5 px-3 min-w-[8.75rem]">부서</th>
                    <th className="py-2.5 px-3 w-24">직급</th>
                    <th className="py-2.5 px-3 w-24">직책</th>
                    {/* 퇴사자는 업무 이메일 대신 개인 이메일, 근태관리 대신 퇴직일자를 보여 준다 */}
                    <th className="hidden @min-[42.5rem]:table-cell py-2.5 px-3 min-w-[11.25rem]">{statusFilter === 'RETIRED' ? '개인 이메일' : '업무 이메일'}</th>
                    {statusFilter !== 'RETIRED' && (
                      <th className="hidden @min-[64.375rem]:table-cell py-2.5 px-3 min-w-[11.25rem]">개인 이메일</th>
                    )}
                    <th className="hidden @min-[51.25rem]:table-cell py-2.5 px-3 w-36">연락처</th>
                    <th className="py-2.5 px-3 text-center w-20">재직상태</th>
                    <th className="hidden @min-[51.25rem]:table-cell py-2.5 px-3 text-center w-24">{statusFilter === 'RETIRED' ? '퇴직일자' : '근태관리'}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEmployees.length > 0 ? (
                    filteredEmployees.map((e, i) => {
                      const isSelected = e.id === selectedUserId;
                      // 전체 탭: 퇴사자 묶음이 시작되는 곳에 구분 줄
                      const startsRetired =
                        statusFilter === 'all' &&
                        e.employmentStatus === 'RETIRED' &&
                        (i === 0 || filteredEmployees[i - 1].employmentStatus !== 'RETIRED');
                      return (
                        <Fragment key={e.id}>
                        {startsRetired && (
                          <tr className="border-y border-border bg-panel-alt/60 text-[0.6875rem] font-bold text-ink3">
                            {/* 열 숨김 규칙을 머리글과 똑같이 맞춰 퇴직일자가 근태관리 열 위에 오게 한다 */}
                            <td className="hidden @min-[64.375rem]:table-cell" />
                            <td colSpan={5} className="py-1.5 px-3">
                              퇴사자 {filteredEmployees.filter((x) => x.employmentStatus === 'RETIRED').length}명
                            </td>
                            <td className="hidden @min-[42.5rem]:table-cell" />
                            <td className="hidden @min-[64.375rem]:table-cell" />
                            <td className="hidden @min-[51.25rem]:table-cell" />
                            <td />
                            <td className="hidden @min-[51.25rem]:table-cell py-1.5 px-3 text-center">퇴직일자</td>
                          </tr>
                        )}
                        <tr
                          key={e.id}
                          onClick={() => {
                            setSelectedUserId(e.id);
                            setShowRrn(false);
                          }}
                          className={`cursor-pointer border-b border-border transition-colors hover:bg-panel-alt/30 ${
                            isSelected ? 'bg-teal-soft/10 font-semibold' : ''
                          }`}
                        >
                          <td className="hidden @min-[64.375rem]:table-cell py-2 px-3 text-center">
                            <span className="relative mx-auto grid h-6.5 w-6.5 place-items-center overflow-hidden rounded-full text-[0.65625rem] font-bold" style={{ backgroundColor: getAvatarStyle(e.userId).bg, color: getAvatarStyle(e.userId).text }}>
                              {initialOf(e.name)}
                              <UserPhoto userId={e.userId} />
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-[0.6875rem] text-ink2">{e.employeeNo}</td>
                          <td className="py-2 px-3 font-bold text-[0.71875rem] text-ink">{e.name}</td>
                          <td className="py-2 px-3 text-[0.71875rem] text-ink2">
                            {e.isPending ? (
                              <span className="text-amber-600 font-medium text-[0.6875rem]">발령대기 (미지정)</span>
                            ) : (
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <span>{e.dept}</span>
                                {(() => {
                                  const concCount = departmentMembers.filter(
                                    (m) => m.userId === e.userId && !m.isPrimary
                                  ).length;
                                  if (concCount > 0) {
                                    return (
                                      <span className="rounded bg-slate-200 px-1.5 py-0.2 text-[0.59375rem] font-bold text-slate-700 border border-slate-300">
                                        +{concCount}겸직
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-[0.71875rem] text-ink2 whitespace-nowrap">{e.position}</td>
                          <td className="py-2 px-3 text-[0.71875rem] text-ink3 whitespace-nowrap">{e.duty}</td>
                          <td className="hidden @min-[42.5rem]:table-cell py-2 px-3 font-mono text-[0.6875rem] text-ink2 whitespace-nowrap">
                            {(e.employmentStatus === 'RETIRED' ? e.personalEmail : e.email) || '-'}
                          </td>
                          {statusFilter !== 'RETIRED' && (
                            <td className="hidden @min-[64.375rem]:table-cell py-2 px-3 font-mono text-[0.6875rem] text-ink3 whitespace-nowrap">{e.personalEmail || '-'}</td>
                          )}
                          <td className="hidden @min-[51.25rem]:table-cell py-2 px-3 font-mono text-[0.6875rem] text-ink3 whitespace-nowrap">{e.phone || '-'}</td>
                          <td className="py-2 px-3 text-center">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 text-[0.59375rem] font-bold ${
                                e.employmentStatus === 'RETIRED'
                                  ? 'border-border bg-panel-alt text-ink3'
                                  : e.isPending
                                  ? 'border-indigo-500/30 bg-indigo-50 text-indigo-600'
                                  : e.employmentStatus === 'LEAVE'
                                  ? 'border-amber/20 bg-amber-soft text-amber'
                                  : 'border-teal/20 bg-teal-soft/20 text-teal'
                              }`}
                            >
                              {e.employmentStatus === 'RETIRED'
                                ? '퇴직'
                                : e.isPending
                                ? '발령대기'
                                : e.employmentStatus === 'LEAVE'
                                ? '휴직'
                                : '재직'}
                            </span>
                          </td>
                          <td className="hidden @min-[51.25rem]:table-cell py-2 px-3 text-center">
                            {e.employmentStatus === 'RETIRED' ? (
                              <span className="font-mono text-[0.6875rem] text-ink3 whitespace-nowrap">{e.resignDate || '-'}</span>
                            ) : (
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[0.59375rem] font-bold ${
                                e.isAttendanceTarget
                                  ? 'border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400'
                                  : 'border-rose-500/30 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-400'
                              }`}
                            >
                              {e.isAttendanceTarget ? '✓ 대상' : '✕ 제외'}
                            </span>
                            )}
                          </td>
                        </tr>
                        </Fragment>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={11} className="p-12 text-center text-ink3 text-[0.71875rem]">
                        {isUsersLoading ? '임직원 목록을 불러오는 중...' : '검색 조건에 일치하는 임직원이 없습니다.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

      </main>

      {/* ==================== C. 임직원 상세 창 ====================
          한 화면에 [인사·소속]과 [개인 신상(인사팀용)]을 나눠 보여 준다. 굵은 글씨는 이름·구역 제목에만. */}
      {selectedUserId && selectedEmp && (
        <>
          <div
            onClick={() => setSelectedUserId(null)}
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs transition-opacity"
          />

          <div className="fixed inset-0 z-50 m-auto flex h-fit max-h-[90vh] w-[45rem] max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-border bg-panel shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            {/* 머리 — 누구인지 한 줄로 */}
            <div className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3.5">
              <div className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full text-[0.9375rem] font-semibold" style={{ backgroundColor: getAvatarStyle(selectedEmp.userId).bg, color: getAvatarStyle(selectedEmp.userId).text }}>
                {initialOf(selectedEmp.name)}
                <UserPhoto userId={selectedEmp.userId} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[0.875rem] font-semibold text-ink">{selectedEmp.name}</span>
                  <span className="font-mono text-[0.6875rem] text-ink3">{selectedEmp.employeeNo}</span>
                  <span
                    className={`rounded border px-1.5 py-px text-[0.625rem] ${
                      selectedEmp.employmentStatus === 'ACTIVE'
                        ? 'border-teal/20 bg-teal-soft/20 text-teal'
                        : selectedEmp.employmentStatus === 'LEAVE'
                        ? 'border-amber/20 bg-amber-soft text-amber'
                        : 'border-border bg-panel-alt text-ink3'
                    }`}
                  >
                    {selectedEmp.employmentStatus === 'ACTIVE' ? '재직' : selectedEmp.employmentStatus === 'LEAVE' ? '휴직' : '퇴직'}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[0.71875rem] text-ink2">
                  {selectedEmp.dept} · {selectedEmp.position}
                  {selectedEmp.duty && ` · ${selectedEmp.duty}`}
                </div>
              </div>
              <button
                onClick={() => setSelectedUserId(null)}
                className="rounded p-1 text-ink3 transition-colors hover:bg-panel-alt hover:text-ink"
                aria-label="닫기"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 text-[0.75rem]">
              {/* 인사·소속 */}
              <section>
                <SectionTitle>인사 · 소속</SectionTitle>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                  <InfoRow label="입사일" mono>{selectedEmp.hireDate || '-'}</InfoRow>
                  {selectedEmp.employmentStatus === 'RETIRED' ? (
                    <InfoRow label="퇴직일" mono>{selectedEmp.resignDate || '-'}</InfoRow>
                  ) : (
                    <InfoRow label="근태 관리">{selectedEmp.isAttendanceTarget ? '대상' : '제외'}</InfoRow>
                  )}
                  <InfoRow label="업무 이메일" mono>{selectedEmp.email || '-'}</InfoRow>
                  <InfoRow label="업무 연락처" mono>{selectedEmp.phone || '-'}</InfoRow>
                </dl>

                <div className="mt-3 overflow-hidden rounded-lg border border-border">
                  {selectedEmpMembers.map((m) => {
                    const deptObj = departments.find((d) => d.id === m.deptId || d.name === m.deptName);
                    const isComm = isCommitteeDept(deptObj || m.deptName);
                    return (
                      <div
                        key={m.id}
                        className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-[0.71875rem] last:border-b-0"
                      >
                        <span
                          className={`w-11 shrink-0 rounded px-1 py-px text-center text-[0.625rem] ${
                            'text-ink3'
                          }`}
                        >
                          {m.isPrimary ? '주소속' : '겸직'}
                        </span>
                        <span className="flex-1 text-ink">{m.deptName}</span>
                        <span className="text-ink3">{isComm ? '직책 없음(위원회)' : m.jobTitle || '팀원'}</span>
                      </div>
                    );
                  })}
                  {selectedEmpMembers.length === 0 && (
                    <div className="px-3 py-1.5 text-[0.71875rem] text-ink3">소속 없음</div>
                  )}
                </div>
              </section>

              {/* 개인 신상 — 인사팀용. 위 업무 정보와 섞이지 않게 따로 묶는다 */}
              {canSeePersonal && (
                <section className="mt-4 border-t border-border pt-4">
                  <SectionTitle>개인 신상 · 인사팀용</SectionTitle>
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                    <InfoRow label="생년월일" mono>
                      {selectedEmp.birthDate || '-'}
                      {selectedEmp.birthDate && (
                        <span className="ml-1.5 font-sans text-[0.65625rem] text-ink3">
                          ({describeBirthday(selectedEmp, calendarToday())}
                          {!selectedEmp.birthdayPublic && ' · 비공개'})
                        </span>
                      )}
                    </InfoRow>
                    <InfoRow label="성별">{selectedEmp.gender || '-'}</InfoRow>
                    <InfoRow label="주민등록번호" mono>
                      {showRrn
                        ? selectedEmp.rrn || '-'
                        : selectedEmp.rrn
                        ? `${selectedEmp.rrn.split('-')[0]}-${selectedEmp.rrn.split('-')[1]?.charAt(0) || ''}******`
                        : '-'}
                      {selectedEmp.rrn && (
                        <button
                          type="button"
                          onClick={() => setShowRrn(!showRrn)}
                          className="ml-2 font-sans text-[0.65625rem] text-teal hover:underline"
                        >
                          {showRrn ? '숨기기' : '전체 보기'}
                        </button>
                      )}
                    </InfoRow>
                    <InfoRow label="최종 학력">{selectedEmp.education || '-'}</InfoRow>
                    <InfoRow label="개인 이메일" mono>{selectedEmp.personalEmail || '-'}</InfoRow>
                    <InfoRow label="비상 연락처" mono>{selectedEmp.emergencyPhone || '-'}</InfoRow>
                    <InfoRow label="주소" wide>{selectedEmp.address || '-'}</InfoRow>
                  </dl>
                </section>
              )}
            </div>

            {isAdmin && selectedEmp.employmentStatus !== 'RETIRED' && (
              <div className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-3">
                <button
                  type="button"
                  onClick={() => handleRetireEmployee(selectedEmp.id)}
                  className="flex items-center gap-1 rounded-lg border border-red/30 px-3 py-1.5 text-[0.71875rem] text-red transition-colors hover:bg-red-soft/20"
                >
                  <AlertTriangle size={13} />
                  퇴직 처리
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(selectedEmp)}
                  className="rounded-lg bg-teal px-3 py-1.5 text-[0.71875rem] text-white transition-opacity hover:opacity-90"
                >
                  인사 발령 / 개인 신상 수정
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ==================== D. 관리자 전용 신규 임직원 등록 모달 (사용자 관리 계정 연동) ==================== */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="flex max-h-[90vh] w-[30rem] flex-col gap-4 overflow-y-auto rounded-xl border border-border bg-panel p-5 shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-border pb-2">
              <span className="text-[0.8125rem] font-extrabold text-navy">👤 임직원 인사 발령 (등록)</span>
              <button onClick={() => setIsCreateModalOpen(false)} className="text-ink3 hover:text-ink p-1">
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleCreateEmployee} className="space-y-3.5">
              {/* 계정 선택 필드 */}
              <div className="flex flex-col gap-1.5 rounded-lg border border-teal/30 bg-teal-soft/10 p-3">
                <label className="text-[0.71875rem] font-extrabold text-teal">
                  1. 발령 대상 계정 선택 (사용자 관리 등록 계정) <span className="text-red">*</span>
                </label>
                <select
                  value={selectedCreateUserId}
                  onChange={(e) => handleSelectCreateUser(e.target.value)}
                  required
                  className="h-9 w-full rounded-lg border border-border bg-panel px-3 text-[0.75rem] font-semibold text-ink outline-none focus:border-teal"
                >
                  <option value="">
                    {unassignedUsers.length > 0
                      ? '발령 대기 계정을 선택하세요'
                      : '현재 발령 대기 중인 신규 계정이 없습니다 (전원 발령 완료)'}
                  </option>
                  {unassignedUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.empNo}) - 발령 대기
                    </option>
                  ))}
                </select>
                {unassignedUsers.length === 0 ? (
                  <span className="text-[0.65625rem] font-semibold text-teal">
                    ✨ 모든 계정이 이미 부서 발령을 마쳤습니다. 신규 직원은 <strong>[사용자 관리]</strong>에서 먼저 계정을 추가해 주세요.
                  </span>
                ) : (
                  <span className="text-[0.65625rem] text-ink3">
                    💡 <strong>[사용자 관리]</strong>에서 생성된 후 아직 부서가 지정되지 않은 계정만 표시됩니다.
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">사번 (계정 연동)</label>
                  <input
                    type="text"
                    value={newEmpNo}
                    disabled
                    placeholder="계정 선택 시 자동 입력"
                    className="h-9 w-full rounded-lg border border-border bg-panel-alt/50 px-3 font-mono text-[0.75rem] text-ink3 outline-none"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">이름 (계정 연동)</label>
                  <input
                    type="text"
                    value={newEmpName}
                    disabled
                    placeholder="계정 선택 시 자동 입력"
                    className="h-9 w-full rounded-lg border border-border bg-panel-alt/50 px-3 text-[0.75rem] font-bold text-ink3 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">소속 부서 (발령)</label>
                  <select
                    value={newEmpDept}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewEmpDept(val);
                      const dObj = departments.find((d) => d.name === val);
                      if (isCommitteeDept(dObj || val)) {
                        setNewEmpDuty('');
                      } else if (!newEmpDuty) {
                        setNewEmpDuty('팀원');
                      }
                    }}
                    className="h-9.5 rounded-lg border border-border bg-panel px-2 text-[0.75rem] outline-none focus:border-teal"
                  >
                    {allDepts.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">직급</label>
                  <select
                    value={newEmpPos}
                    onChange={(e) => setNewEmpPos(e.target.value)}
                    className="h-9.5 rounded-lg border border-border bg-panel px-2 text-[0.75rem] outline-none focus:border-teal"
                  >
                    {allPositions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">직책</label>
                  {(() => {
                    const isComm = isCommitteeDept(departments.find((d) => d.name === newEmpDept) || newEmpDept);
                    return (
                      <select
                        value={isComm ? '' : newEmpDuty}
                        disabled={isComm}
                        onChange={(e) => setNewEmpDuty(e.target.value)}
                        className="h-9.5 rounded-lg border border-border bg-panel px-2 text-[0.75rem] outline-none focus:border-teal disabled:bg-panel-alt/50 disabled:text-ink3"
                      >
                        {isComm ? (
                          <option value="">직책 없음 (위원회)</option>
                        ) : (
                          allJobTitles.map((j) => (
                            <option key={j} value={j}>
                              {j}
                            </option>
                          ))
                        )}
                      </select>
                    );
                  })()}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">업무 이메일</label>
                  <input
                    type="email"
                    value={newEmpEmail}
                    onChange={(e) => setNewEmpEmail(e.target.value)}
                    placeholder="name@workfit.co.kr"
                    className="h-9 w-full rounded-lg border border-border bg-panel px-3 font-mono text-[0.75rem] outline-none focus:border-teal"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">업무 연락처</label>
                  <input
                    type="text"
                    value={newEmpPhone}
                    onChange={(e) => setNewEmpPhone(e.target.value)}
                    placeholder="010-0000-0000"
                    className="h-9 w-full rounded-lg border border-border bg-panel px-3 font-mono text-[0.75rem] outline-none focus:border-teal"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">입사일</label>
                  <DateInput
                    value={newEmpHireDate}
                    onChange={(e) => setNewEmpHireDate(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border bg-panel px-3 text-[0.75rem] outline-none focus:border-teal"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">주민등록번호</label>
                  <input
                    type="text"
                    value={newEmpRrn}
                    onChange={(e) => setNewEmpRrn(e.target.value)}
                    placeholder="900101-1234567"
                    className="h-9 w-full rounded-lg border border-border bg-panel px-3 font-mono text-[0.75rem] outline-none focus:border-teal"
                  />
                </div>
              </div>

              {/* 근태 관리 대상 여부 설정 */}
              <div className="flex items-center justify-between rounded-lg border border-border bg-panel-alt/30 p-2.5">
                <div>
                  <span className="text-[0.71875rem] font-bold text-ink">근태 관리 대상</span>
                  <p className="text-[0.625rem] text-ink3">
                    OFF 시 전사 근태/휴가 관리 및 연차 원장에서 제외됩니다 (비상근·대표이사 등).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setNewEmpIsAttendanceTarget(!newEmpIsAttendanceTarget)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[0.6875rem] font-extrabold transition-all cursor-pointer ${
                    newEmpIsAttendanceTarget
                      ? 'border-teal bg-teal text-white shadow-xs'
                      : 'border-slate-300 bg-slate-100 text-slate-600'
                  }`}
                >
                  <span>{newEmpIsAttendanceTarget ? '✓ 대상 (ON)' : '✕ 제외 (OFF)'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">개인 이메일</label>
                  <input
                    type="email"
                    value={newEmpPersonalEmail}
                    onChange={(e) => setNewEmpPersonalEmail(e.target.value)}
                    placeholder="personal@email.com"
                    className="h-9 w-full rounded-lg border border-border bg-panel px-3 font-mono text-[0.75rem] outline-none focus:border-teal"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">비상 연락처</label>
                  <input
                    type="text"
                    value={newEmpEmergencyPhone}
                    onChange={(e) => setNewEmpEmergencyPhone(e.target.value)}
                    placeholder="010-9999-8888"
                    className="h-9 w-full rounded-lg border border-border bg-panel px-3 font-mono text-[0.75rem] outline-none focus:border-teal"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">주소</label>
                  <input
                    type="text"
                    value={newEmpAddress}
                    onChange={(e) => setNewEmpAddress(e.target.value)}
                    placeholder="자택 주소 입력"
                    className="h-9 w-full rounded-lg border border-border bg-panel px-3 text-[0.75rem] outline-none focus:border-teal"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-bold text-ink2">최종 학력</label>
                  <input
                    type="text"
                    value={newEmpEducation}
                    onChange={(e) => setNewEmpEducation(e.target.value)}
                    placeholder="예: 대학교 학사"
                    className="h-9 w-full rounded-lg border border-border bg-panel px-3 text-[0.75rem] outline-none focus:border-teal"
                  />
                </div>
              </div>

              <div className="flex shrink-0 justify-end gap-2 border-t border-border/40 pt-3">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="rounded-lg border px-4 py-2 font-bold text-ink2 hover:bg-panel-alt"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal px-5 py-2 font-bold text-white hover:opacity-90"
                >
                  등록 완료
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== E. 관리자 전용 임직원 정보 수정 창 ====================
          상세 창과 같은 구성 — 한 화면에 [인사·소속]과 [개인 신상]을 구분선으로 나눈다. */}
      {isEditModalOpen && selectedEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <form
            onSubmit={handleUpdateEmployee}
            className="flex max-h-[90vh] w-[40rem] max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-border bg-panel text-[0.75rem] shadow-2xl"
          >
            {/* 머리 — 이름·사번은 계정 정보라 여기서 바꾸지 않는다(사용자 관리에서) */}
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-5 py-3.5">
              <span className="text-[0.875rem] font-semibold text-ink">{editEmpName}</span>
              <span className="font-mono text-[0.6875rem] text-ink3">{selectedEmp.employeeNo}</span>
              <span className="text-[0.75rem] text-ink3">정보 수정</span>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="ml-auto rounded p-1 text-ink3 hover:bg-panel-alt hover:text-ink"
                aria-label="닫기"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* 인사 · 소속 */}
              <section>
                <SectionTitle>인사 · 소속</SectionTitle>
                <div className="grid grid-cols-3 gap-x-3 gap-y-3">
                  <EditField label="소속 부서">
                    <select
                      value={editEmpDept}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditEmpDept(val);
                        const dObj = departments.find((d) => d.name === val);
                        if (isCommitteeDept(dObj || val)) {
                          setEditEmpDuty('');
                        } else if (!editEmpDuty) {
                          setEditEmpDuty('팀원');
                        }
                      }}
                      className={EDIT_INPUT}
                    >
                      {allDepts.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </EditField>
                  <EditField label="직급">
                    <select value={editEmpPos} onChange={(e) => setEditEmpPos(e.target.value)} className={EDIT_INPUT}>
                      {allPositions.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </EditField>
                  <EditField label="직책">
                    {(() => {
                      const isComm = isCommitteeDept(departments.find((d) => d.name === editEmpDept) || editEmpDept);
                      return (
                        <select
                          value={isComm ? '' : editEmpDuty}
                          disabled={isComm}
                          onChange={(e) => setEditEmpDuty(e.target.value)}
                          className={EDIT_INPUT}
                        >
                          {isComm ? (
                            <option value="">직책 없음(위원회)</option>
                          ) : (
                            allJobTitles.map((j) => (
                              <option key={j} value={j}>
                                {j}
                              </option>
                            ))
                          )}
                        </select>
                      );
                    })()}
                  </EditField>

                  <EditField label="재직 상태">
                    <select
                      value={editEmpStatus}
                      onChange={(e) => setEditEmpStatus(e.target.value as EmploymentStatus)}
                      className={EDIT_INPUT}
                    >
                      <option value="ACTIVE">재직</option>
                      <option value="LEAVE">휴직</option>
                      {/* 퇴직은 [퇴직 처리](계정 비활성화·상급자 재연결 포함)로만 한다 */}
                    </select>
                  </EditField>
                  <EditField label="입사일">
                    <DateInput value={editEmpHireDate} onChange={(e) => setEditEmpHireDate(e.target.value)} className={EDIT_INPUT} />
                  </EditField>
                  <EditField label="근태 관리">
                    <label
                      className="flex h-8 cursor-pointer items-center gap-1.5 text-ink"
                      title="끄면 전사 근태·휴가 관리와 연차 원장에서 빠집니다(비상근·대표이사 등)"
                    >
                      <input
                        type="checkbox"
                        checked={editEmpIsAttendanceTarget}
                        onChange={(e) => setEditEmpIsAttendanceTarget(e.target.checked)}
                        className="accent-teal"
                      />
                      대상
                    </label>
                  </EditField>

                  <EditField label="업무 이메일" className="col-span-2">
                    <input
                      type="email"
                      value={editEmpEmail}
                      onChange={(e) => setEditEmpEmail(e.target.value)}
                      className={`${EDIT_INPUT} font-mono`}
                    />
                  </EditField>
                  <EditField label="업무 연락처">
                    <input
                      type="text"
                      value={editEmpPhone}
                      onChange={(e) => setEditEmpPhone(e.target.value)}
                      className={`${EDIT_INPUT} font-mono`}
                    />
                  </EditField>
                </div>

                {/* 겸직 */}
                <div className="mt-3">
                  <div className="mb-1 text-[0.6875rem] text-ink3">겸직</div>
                  <div className="overflow-hidden rounded-lg border border-border">
                    {departmentMembers
                      .filter((m) => m.userId === selectedEmp.userId && !m.isPrimary)
                      .map((m) => {
                        const deptObj = departments.find((d) => d.id === m.deptId || d.name === m.deptName);
                        const isComm = isCommitteeDept(deptObj || m.deptName);
                        return (
                          <div key={m.id} className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-[0.71875rem]">
                            <span className="flex-1 text-ink">{m.deptName}</span>
                            <span className="text-ink3">{isComm ? '직책 없음(위원회)' : m.jobTitle || '팀원'}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveConcurrentAffiliation(m.id, m.deptName)}
                              className="ml-2 text-[0.6875rem] text-ink3 hover:text-red"
                            >
                              해제
                            </button>
                          </div>
                        );
                      })}
                    {/* 겸직 추가 */}
                    <div className="flex items-center gap-2 px-3 py-1.5">
                      <select
                        value={newConcDeptId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewConcDeptId(val);
                          const dept = departments.find((d) => d.id === val);
                          if (isCommitteeDept(dept)) {
                            setNewConcJobTitle('');
                          } else if (!newConcJobTitle) {
                            setNewConcJobTitle('팀원');
                          }
                        }}
                        className={`${EDIT_INPUT} flex-1`}
                      >
                        <option value="">겸직 부서 추가…</option>
                        {departments
                          .filter(
                            (d) =>
                              d.name !== editEmpDept &&
                              !departmentMembers.some((m) => m.userId === selectedEmp.userId && (m.deptId === d.id || m.deptName === d.name))
                          )
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} {isCommitteeDept(d) ? '(위원회)' : ''}
                            </option>
                          ))}
                      </select>
                      {(() => {
                        const isComm = isCommitteeDept(departments.find((d) => d.id === newConcDeptId));
                        return (
                          <select
                            value={isComm ? '' : newConcJobTitle}
                            disabled={!newConcDeptId || isComm}
                            onChange={(e) => setNewConcJobTitle(e.target.value)}
                            className={`${EDIT_INPUT} !w-28`}
                          >
                            {isComm ? (
                              <option value="">직책 없음</option>
                            ) : (
                              allJobTitles.map((j) => (
                                <option key={j} value={j}>
                                  {j}
                                </option>
                              ))
                            )}
                          </select>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={handleAddConcurrentAffiliation}
                        disabled={!newConcDeptId}
                        className="h-8 rounded-lg border border-border px-3 text-[0.71875rem] text-ink2 hover:bg-panel-alt disabled:opacity-40"
                      >
                        추가
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* 개인 신상 — 구분선으로만 나눈다 */}
              <section className="border-t border-border pt-4">
                <SectionTitle>개인 신상 · 인사팀용</SectionTitle>
                <div className="grid grid-cols-3 gap-x-3 gap-y-3">
                  <EditField label="주민등록번호">
                    <input
                      type="text"
                      value={editEmpRrn}
                      onChange={(e) => {
                        setEditEmpRrn(e.target.value);
                        const parsed = parseRrnInfo(e.target.value);
                        if (parsed.gender) setEditEmpGender(parsed.gender);
                        if (parsed.birthDate) setEditEmpBirthDate(parsed.birthDate);
                      }}
                      placeholder="900101-1234567"
                      className={`${EDIT_INPUT} font-mono`}
                    />
                  </EditField>
                  <EditField label="생년월일">
                    <DateInput value={editEmpBirthDate} onChange={(e) => setEditEmpBirthDate(e.target.value)} className={EDIT_INPUT} />
                  </EditField>
                  <EditField label="성별">
                    <select value={editEmpGender} onChange={(e) => setEditEmpGender(e.target.value)} className={EDIT_INPUT}>
                      <option value="">선택</option>
                      <option value="남성">남성</option>
                      <option value="여성">여성</option>
                    </select>
                  </EditField>

                  <EditField label="생일">
                    <div className="flex h-8 items-center gap-3 text-ink">
                      <label className="flex cursor-pointer items-center gap-1">
                        <input type="checkbox" checked={editEmpBirthLunar} onChange={(e) => setEditEmpBirthLunar(e.target.checked)} className="accent-teal" />
                        음력
                      </label>
                      <label className="flex cursor-pointer items-center gap-1">
                        <input type="checkbox" checked={editEmpBirthdayPublic} onChange={(e) => setEditEmpBirthdayPublic(e.target.checked)} className="accent-teal" />
                        공개
                      </label>
                    </div>
                  </EditField>
                  <EditField label="최종 학력" className="col-span-2">
                    <input
                      type="text"
                      value={editEmpEducation}
                      onChange={(e) => setEditEmpEducation(e.target.value)}
                      placeholder="예: 대학교 학사"
                      className={EDIT_INPUT}
                    />
                  </EditField>

                  <EditField label="개인 이메일" className="col-span-2">
                    <input
                      type="email"
                      value={editEmpPersonalEmail}
                      onChange={(e) => setEditEmpPersonalEmail(e.target.value)}
                      placeholder="personal@email.com"
                      className={`${EDIT_INPUT} font-mono`}
                    />
                  </EditField>
                  <EditField label="비상 연락처">
                    <input
                      type="text"
                      value={editEmpEmergencyPhone}
                      onChange={(e) => setEditEmpEmergencyPhone(e.target.value)}
                      placeholder="010-9999-8888"
                      className={`${EDIT_INPUT} font-mono`}
                    />
                  </EditField>

                  <EditField label="자택 주소" className="col-span-3">
                    <input
                      type="text"
                      value={editEmpAddress}
                      onChange={(e) => setEditEmpAddress(e.target.value)}
                      placeholder="지번/도로명 주소 입력"
                      className={EDIT_INPUT}
                    />
                  </EditField>
                </div>
              </section>
            </div>

            <div className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-3">
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="rounded-lg border border-border px-4 py-1.5 text-[0.71875rem] text-ink2 hover:bg-panel-alt"
              >
                취소
              </button>
              <button type="submit" className="rounded-lg bg-teal px-4 py-1.5 text-[0.71875rem] text-white hover:opacity-90">
                저장
              </button>
            </div>
          </form>
        </div>
      )}
      <RetireModal
        key={retiring?.id ?? 'none'}
        open={retiring !== null}
        user={retiring}
        onClose={() => setRetiring(null)}
        onDone={(message) => alert(message)}
      />
    </div>
  );
}

/** 상세 창 한 줄 — 왼쪽 이름표, 오른쪽 값(보통 굵기) */
function InfoRow({ label, children, mono, wide }: { label: string; children: ReactNode; mono?: boolean; wide?: boolean }) {
  return (
    <div className={`flex min-w-0 items-baseline gap-3 ${wide ? 'col-span-2' : ''}`}>
      <dt className="w-[4.75rem] shrink-0 text-[0.6875rem] text-ink3">{label}</dt>
      <dd className={`min-w-0 break-all text-ink ${mono ? 'font-mono text-[0.71875rem]' : ''}`}>{children}</dd>
    </div>
  );
}

/** 상세·수정 창의 구역 제목 */
function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-2.5 text-[0.71875rem] font-semibold text-ink2">{children}</h3>;
}

const EDIT_INPUT =
  'h-8 w-full rounded-md border border-border bg-panel px-2.5 text-[0.75rem] text-ink outline-none focus:border-teal disabled:bg-panel-alt disabled:text-ink3';

/** 수정 창 입력 칸 — 위 이름표(보통 굵기) + 입력 */
function EditField({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <span className="text-[0.6875rem] text-ink3">{label}</span>
      {children}
    </div>
  );
}
