import ExpoModulesCore
internal import React

/// 밤 시각표 — 장면 때 고르기(packages/shared/src/scene.ts SCENE_TIME_STARTS)와 같다. 서버 테스트가 맞춰 본다.
enum NightSplash {
  static let nightStartHour = 20
  static let morningStartHour = 5
  /// 시스템 스플래시 화면이 밝은 모습에서 밤 모습으로 옮겨 가는 시간
  static let dimSeconds = 0.4

  /// 이번 실행에서 스플래시를 밤 모습으로 옮겼다 (메인 스레드에서 한 번 쓰고, JS가 읽는다)
  static var dimmed = false

  static func isNight(_ date: Date) -> Bool {
    let hour = Calendar.current.component(.hour, from: date)
    return hour >= nightStartHour || hour < morningStartHour
  }
}

/// 네이티브 스플래시(expo-splash-screen이 스토리보드로 띄운 뷰)는 기기 모드만 안다.
/// 밤에 열면 그 뷰를 다크 모습(app.json splash.dark — 노말 밤 바탕)으로 겹쳐 옮겨, 밝은 기기에서도
/// 앱을 여는 확대 애니메이션 뒤부터는 밤 바탕이 되게 한다. 이어서 JS의 BootSplash가 그 색에서 이어받는다.
/// 기기 모드에는 손대지 않는다 — 스플래시 뷰 하나에만 덮어쓴다.
public class NightSplashAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func customizeRootView(_ rootView: UIView) {
    guard NightSplash.isNight(Date()) else {
      return
    }
    // 모든 구독자가 루트 뷰를 꾸민 뒤(expo-splash-screen이 스플래시 뷰를 붙인 뒤)에 옮긴다
    DispatchQueue.main.async {
      // loadingView는 Swift에서 늘 있는 것처럼 보이지만 스토리보드가 없는 빌드에서는 비어 있다 — 키로 꺼내 본다
      guard let host = rootView as? RCTSurfaceHostingProxyRootView,
            let splash = host.value(forKey: "loadingView") as? UIView else {
        return
      }
      NightSplash.dimmed = true
      UIView.transition(with: splash, duration: NightSplash.dimSeconds, options: .transitionCrossDissolve) {
        splash.overrideUserInterfaceStyle = .dark
      }
    }
  }
}
