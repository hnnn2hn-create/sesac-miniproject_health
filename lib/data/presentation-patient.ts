// 발표 전용 고정 가상 환자. 사용자 저장소와 연결하지 않는다.
export const presentationPatient = {
  name: "김영수",
  age: 70,
  sex: "남성",
  histories: {
    medical: [
      { label: "고혈압", detail: "10년 전 진단. 현재 내과 외래 추적 중." },
      { label: "제2형 당뇨병", detail: "8년 전 진단. 현재 내과 외래 추적 중." },
    ],
    surgery: [
      { label: "대장암 수술", detail: "10년 전 대장암으로 대장 일부 절제술을 받고 입원함." },
    ],
    medication: [
      { label: "암로디핀", detail: "혈압약으로 복용 중이라고 입력함." },
      { label: "메트포르민", detail: "당뇨약으로 복용 중이라고 입력함." },
      { label: "건강기능식품·항응고제", detail: "복용 여부 확인 전." },
    ],
    allergy: [
      { label: "갑각류", detail: "새우를 먹은 뒤 두드러기가 난 적이 있다고 보고함." },
      { label: "약물 알레르기", detail: "확인 전." },
    ],
    family: [
      { label: "아버지", detail: "고혈압, 당뇨병, 담낭암." },
      { label: "어머니", detail: "고혈압, 당뇨병, 고지혈증." },
    ],
    social: [
      { label: "흡연", detail: "과거 하루 반 갑씩 20년. 10년 전 금연." },
      { label: "음주", detail: "주 1회 맥주 1잔 정도." },
      { label: "직업상 유해 물질 노출", detail: "확인 전." },
    ],
  },
} as const;
