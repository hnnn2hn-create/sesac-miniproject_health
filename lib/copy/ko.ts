// 앱에 보이는 문구는 이 파일에 모은다(MVP-SPEC 2절). PRD 6.4 EXP-1 금지 표현을 쓰지 않는다.
export const ko = {
  appName: "건강내비",
  appDescription: "처방전과 진료 기록을 정리하고 가족과 함께 복약을 챙기는 도구",
  login: {
    title: "로그인",
    email: "이메일",
    password: "비밀번호",
    passwordHint: "비밀번호는 10자 이상이어야 합니다.",
    submit: "로그인",
    signUp: "가입하기",
    signUpHint: "처음이라면 이메일과 비밀번호를 입력하고 가입하기를 누르세요.",
    forgotPassword: "비밀번호를 잊었다면 운영자에게 문의하세요. 본인 확인 뒤 임시 비밀번호를 설정해 드립니다.",
  },
  home: {
    title: "내 건강 기록",
    signedInAs: "로그인한 계정",
    settings: "설정",
    consent: "동의 관리",
  },
  consent: {
    title: "동의 관리",
    intro: "항목마다 따로 동의합니다. 동의한 문서 버전과 시각을 기록합니다.",
    items: {
      terms: {
        title: "서비스 이용약관",
        description: "건강내비를 쓰려면 필요합니다. 동의하지 않으면 서비스를 이용할 수 없습니다.",
      },
      sensitive: {
        title: "민감정보(건강정보) 처리",
        description:
          "서류 업로드 등 건강정보를 처음 입력하기 전에 필요합니다. 동의하지 않으면 건강정보를 입력할 수 없습니다.",
      },
      overseas_transfer: {
        title: "외부 AI 서비스 처리(국외 이전)",
        description:
          "가린 서류 이미지를 외부 AI 서비스로 읽기 전에 필요합니다. 동의하지 않으면 직접 입력으로 대신합니다.",
      },
    },
    agree: "동의하기",
    agreed: "동의함",
    version: "버전",
    agreedAt: "동의 시각",
    granted: "동의를 저장했습니다.",
    back: "내 건강 기록으로",
  },
  settings: {
    title: "설정",
    changePassword: "비밀번호 변경",
    newPassword: "새 비밀번호",
    confirmPassword: "새 비밀번호 확인",
    submit: "변경하기",
    changed: "비밀번호를 바꿨습니다.",
    signOut: "로그아웃",
    back: "내 건강 기록으로",
  },
  errors: {
    invalidInput: "이메일과 비밀번호를 확인해 주세요.",
    passwordTooShort: "비밀번호는 10자 이상이어야 합니다.",
    passwordMismatch: "새 비밀번호가 서로 다릅니다.",
    signInFailed: "이메일 또는 비밀번호가 맞지 않습니다.",
    signUpFailed: "가입하지 못했습니다. 이미 가입한 이메일인지 확인해 주세요.",
    updateFailed: "비밀번호를 바꾸지 못했습니다. 다시 시도해 주세요.",
    unauthorized: "다시 로그인해 주세요.",
    noProfile: "본인 프로필이 아직 없어 동의를 저장할 수 없습니다.",
    consentFailed: "동의를 저장하지 못했습니다. 다시 시도해 주세요.",
  },
} as const;

export type ErrorCode = keyof typeof ko.errors;

export function errorMessage(code: string | undefined): string | null {
  if (!code || !Object.hasOwn(ko.errors, code)) return null;
  return ko.errors[code as ErrorCode];
}
