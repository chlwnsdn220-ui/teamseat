export type DrawMethod = 'ladder' | 'ball' | 'roulette';

export type TableLayout = 'circle' | 'rect';

export type ControlMode = 'host_batch' | 'host_sequential' | 'self_pick';

export type RoomStatus = 'waiting' | 'drawing' | 'completed';

export interface Participant {
  id: string;
  name: string;
  assignedSeatId: string | null;
  joinedAt: number;
}

export interface Seat {
  id: string;
  tableIndex: number; // 0-based table index
  seatNumber: number; // 1-based seat number within the table
  occupantId: string | null;
}

export interface DrawPickEvent {
  participantId: string;
  participantName: string;
  seatId: string;
  pickedAt: number;
}

export interface DrawSession {
  seed: number;
  startedAt: number;
  method: DrawMethod;
  assignments?: Record<string, string>;
  ladderSeatOrder?: string[];
  lastPick?: DrawPickEvent | null;
}

export interface ActiveDraw {
  participantId: string;
  participantName: string;
  seatId: string;
  method: DrawMethod;
  seed: number;
  triggeredAt: number;
}

export interface RoomState {
  id: string;
  title: string;
  hostToken: string;
  allowEveryoneControl: boolean;
  status: RoomStatus;
  controlMode: ControlMode;
  drawMethod: DrawMethod;
  tableLayout: TableLayout;
  tableCount: number;
  participants: Participant[];
  seats: Seat[];
  drawSession?: DrawSession | null;
  activeDraw?: ActiveDraw | null;
  createdAt: number;
}

export const DRAW_METHOD_META: Record<
  DrawMethod,
  { label: string; description: string }
> = {
  ladder: {
    label: '사다리 타기',
    description: '긴장감 넘치는 클래식 사다리 매칭',
  },
  ball: {
    label: '공뽑기',
    description: '캡슐 볼을 하나씩 추첨해 자리 배정',
  },
  roulette: {
    label: '원판 룰렛',
    description: '회전하는 룰렛으로 랜덤 좌석 결정',
  },
};

export const TABLE_LAYOUT_META: Record<
  TableLayout,
  { label: string; description: string }
> = {
  circle: {
    label: '원형 테이블',
    description: '둥글게 둘러앉는 원탁 배치',
  },
  rect: {
    label: '사각 테이블',
    description: '마주 보고 앉는 일반 사각 배치',
  },
};

export const CONTROL_MODE_META: Record<
  ControlMode,
  { label: string; description: string }
> = {
  host_batch: {
    label: '방장 일괄 추첨',
    description: '방장이 한 번에 전체 좌석을 추첨하고 결과를 공유합니다.',
  },
  host_sequential: {
    label: '방장 한 명씩 추첨',
    description: '방장이 인원을 한 명씩 클릭해 순차적으로 추첨·공개합니다.',
  },
  self_pick: {
    label: '팀원 각자 직접 뽑기',
    description: '참가자가 본인 이름을 선택해 직접 자리를 뽑습니다.',
  },
};

export const ROOM_STATUS_META: Record<
  RoomStatus,
  { label: string; badgeClass: string }
> = {
  waiting: {
    label: '대기 중',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  drawing: {
    label: '추첨 진행 중',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  completed: {
    label: '배정 완료',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};
