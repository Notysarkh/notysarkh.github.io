# Switches the app and extension targets of an Xcode project to manual signing for the Release configuration.
# CocoaPods targets are left alone: they refuse a provisioning profile.
# Usage: TEAM_ID=... PROFILES_JSON='{"bundle.id":"Profile name"}' ruby ios-manual-signing.rb path/to/App.xcodeproj
require 'json'
require 'xcodeproj'

project = Xcodeproj::Project.open(ARGV.fetch(0))
team = ENV.fetch('TEAM_ID')
profiles = JSON.parse(ENV.fetch('PROFILES_JSON'))
signed = 0

project.native_targets.each do |target|
  type = target.product_type.to_s
  next unless type.start_with?('com.apple.product-type.application') || type.include?('extension')

  target.build_configurations.each do |config|
    next unless config.name == 'Release'

    bundle_id = config.resolve_build_setting('PRODUCT_BUNDLE_IDENTIFIER', target)
    profile = profiles[bundle_id] or abort("error: no provisioning profile for target #{target.name} (#{bundle_id})")
    settings = config.build_settings
    settings['CODE_SIGN_STYLE'] = 'Manual'
    settings['DEVELOPMENT_TEAM'] = team
    settings['CODE_SIGN_IDENTITY'] = 'Apple Distribution'
    settings['CODE_SIGN_IDENTITY[sdk=iphoneos*]'] = 'Apple Distribution'
    settings['PROVISIONING_PROFILE_SPECIFIER'] = profile
    puts "#{target.name}: #{bundle_id} signed manually"
    signed += 1
  end
end

abort('error: no app or extension target found') if signed.zero?
project.save
