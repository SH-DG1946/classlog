// 카카오 애드핏 광고단위 ID (DAN-으로 시작)를 넣으면 그 자리에 광고가 보입니다. 비어 있으면 광고가 없습니다.
// 애드핏 매체 주소는 이 사이트 주소(내아이디.github.io)와 같아야 합니다.
// 크기는 광고단위를 만들 때 고른 크기와 같아야 합니다. 같은 광고단위를 한 화면에 두 번 쓰지 않도록 자리마다 따로 만드세요.
export const adsConfig = {
  // 휴대폰 · 기록하기 (2·3번째 질문 아래, 버튼 아래에 한 개)
  recordPhone: { unit: "DAN-2eccef2Z0hjLicoa", width: 320, height: 100 },
  // 휴대폰 · 찾아보기: 기록 사이사이에 최대 4개 (단위 ID 4개)
  listPhone: {
    units: ["DAN-WaAD1csUeCGBwetB", "DAN-q1IFZoRj5c9wi4PY", "DAN-UFhbXrZgeTeskFyW", "DAN-aYwt1AnzQ7toIQfI"],
    width: 320,
    height: 100,
  },
  // PC · 기록하기와 찾아보기 양옆의 긴 배너 (화면 너비 1200px 이상일 때)
  sideLeft: { unit: "DAN-5A96MtEUuzr5nObp", width: 160, height: 600 },
  sideRight: { unit: "DAN-vvgjpNn2AmsoO0gZ", width: 160, height: 600 },
  // PC · 찾아보기: 기록 카드 사이 (5개마다 1개)
  // 찾아보기 전체 광고는 최대 4개. 너비 900~1199px에서는 필터 아래 광고가 있어 목록에는 3개까지만 씁니다.
  listPc: { units: ["DAN-Uz7PnogiqWkHeEVR", "DAN-Uud0nQgR5tuD0UA5", "DAN-X7rxyDZIWMyFF7xF", "DAN-GNC1szY6yDDUSYHW"], width: 300, height: 250 },
  // PC · 너비 900~1199px(양옆 배너가 없을 때)의 빈 공간: 찾아보기 필터 아래, 기록하기 아래(2개, 나란히)
  filterPc: { unit: "DAN-OKiE2FPDbRSgvSCT", width: 300, height: 250 },
  recordPc: { units: ["DAN-fOLwSD234mYKhTgi", "DAN-yuyQl8NXKkTvMKQi"], width: 300, height: 250 },
};
