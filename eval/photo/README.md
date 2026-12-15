# 실촬영 분할 (PRD D-11b·D-12b)

합성 처방전(가상값)을 인쇄해 휴대폰으로 찍은 사진으로 정확도(AC-F01-5 ②)와 가림 누락(NFR-02, D-12b)을 잰다.
2026-12-15 현재 사진은 없다. 사진이 생기면 `npm run eval`이 자동으로 이 분할을 함께 채점하고 촬영 조건 태그별로 따로 보고한다.

## 준비

1. `npm run eval:gen` → `eval/synthetic/images/syn-*.jpg`를 인쇄한다(가상값만 있음. 실제 서류는 쓰지 않는다).
2. 휴대폰 2종 이상으로 20장 이상 찍는다. 조건을 섞는다: `구김`, `조명`(어둡거나 한쪽만 밝음), `기울기`, `그림자`. 아무 조건도 없으면 `기본`.
3. 사진을 이 폴더에 `photo-001.jpg`처럼 넣는다(EXIF 회전은 실행기가 바로 세운다).
4. `manifest.json`을 `manifest.example.json` 형식으로 만든다.

## manifest.json 형식

| 키 | 뜻 |
|----|----|
| `id` | 사진 id |
| `file` | 이 폴더 안 파일 이름 |
| `truth` | 인쇄한 합성 서류 id(`eval/synthetic/samples/<id>.json`의 정답을 쓴다) |
| `phone` | 휴대폰 구분(예: `A`, `B`) |
| `tags` | 촬영 조건 태그 목록 |
| `rrn_boxes` | 정답: 사진 속 주민등록번호 글자 영역(픽셀, 바로 세운 사진 기준) |
| `mask_regions` | 앱에서 사용자가 칠하는 것처럼 정한 가림 영역(`kind`: rrn·name·manual) |

`rrn_boxes`가 `mask_regions`에 다 덮이지 않으면 가림 누락 1건이다. 누락이 1건이라도 있으면 NFR-02 미달이다.

실촬영 식별자 영역 100개(D-12b)는 이 파일의 `rrn_boxes`와 `masking/`(마스킹 측정만 하는 추가 사진)을 더해 `npm run eval:mask`가 센다. `masking/README.md` 참고.
