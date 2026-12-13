# 데생 인형 (Drawing Mannequin)

관절 하나하나를 움직일 수 있는 3D 데생 인형 프로그램입니다. Windows와 Android에서 오프라인으로 실행됩니다.

## 다운로드

- 다운로드 페이지: https://kimhyunsu0326.github.io/Drawing-Mannequin/
- 릴리스: https://github.com/kimhyunsu0326/Drawing-Mannequin/releases/latest

## 주요 기능

- 전신 82개 관절 (척추·목 마디, 손가락·발가락 마디까지), 사람의 가동 범위 제한과 유연성(0~100)
- 조작 방식 두 가지: 관절 기즈모 회전 / 부위 드래그(IK, 손발 고정)
- 체형: 성별, 키(30~300cm), 등신(2~9), 개별 비율, 신체 밀도(근육량·체격·지방량 → 부위별 → 극세 조정)
- 인형 여러 개 배치, 카메라(피사체 고정 회전 / WASD 자유 이동), 실행취소·다시실행
- 소품: 정다면체 5종(꼭짓점 편집), 구(지름), 원뿔대(위·아래 지름, 길이), 합치기·분해, 9색 팔레트
- 배경(그리드·회색·흰색·검은색), 조명 방향과 그림자
- 포즈·소품·장면 저장, 파일로 백업, 이미지(PNG) 저장

## 개발

```bash
npm install
npm run build        # www/app.js 생성
npm run electron     # PC에서 실행
```

`main` 브랜치에 올리면 GitHub Actions가 Windows(.exe)와 Android(.apk)를 빌드해서 릴리스에 올립니다.
버전을 올리려면 `package.json`의 `version`을 바꿔주세요.
