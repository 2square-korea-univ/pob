Pod::Spec.new do |s|
  s.name           = 'NightSplash'
  s.version        = '1.0.0'
  s.summary        = '밤에 여는 앱의 첫 화면을 밤 바탕으로 (하루던전)'
  s.description    = '네이티브 스플래시를 밤 시각이면 곧바로 어두운 모습으로 옮긴다'
  s.license        = 'MIT'
  s.author         = 'HaruDungeon'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
