import ExpoModulesCore

/// JS의 BootSplash가 네이티브 스플래시와 같은 색에서 이어받도록, 밤 모습으로 옮겼는지 알려 준다.
public class NightSplashModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NightSplash")

    Function("isDimmed") { () -> Bool in
      NightSplash.dimmed
    }
  }
}
