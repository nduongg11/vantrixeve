import Foundation
import Capacitor
import CallKit
import PushKit
import AVFoundation
import UserNotifications

@objc(PeakZoneCallKitPlugin)
public class PeakZoneCallKitPlugin: CAPPlugin, CAPBridgedPlugin, PKPushRegistryDelegate, CXProviderDelegate {
    public let identifier = "PeakZoneCallKitPlugin"
    public let jsName = "PeakZoneCallKit"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getVoipToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPendingCallAction", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestNotificationPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getNotificationPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endCall", returnType: CAPPluginReturnPromise)
    ]

    private var registry: PKPushRegistry?
    private var provider: CXProvider?
    private var voipToken = ""
    private var calls: [UUID: [String: Any]] = [:]
    private var pendingAction: [String: Any]?

    public override func load() {
        super.load()
        let configuration = CXProviderConfiguration(localizedName: "PEAKZONE")
        configuration.supportsVideo = true
        configuration.maximumCallGroups = 1
        configuration.maximumCallsPerCallGroup = 1
        configuration.supportedHandleTypes = [.generic, .phoneNumber]
        let callProvider = CXProvider(configuration: configuration)
        callProvider.setDelegate(self, queue: DispatchQueue.main)
        provider = callProvider

        let pushRegistry = PKPushRegistry(queue: DispatchQueue.main)
        pushRegistry.delegate = self
        pushRegistry.desiredPushTypes = [.voIP]
        registry = pushRegistry
    }

    @objc func getVoipToken(_ call: CAPPluginCall) {
        guard !voipToken.isEmpty else {
            call.reject("Chưa nhận được VoIP Push token. Hãy kiểm tra capability PushKit và APNs.")
            return
        }
        call.resolve(["token": voipToken])
    }

    @objc func getPendingCallAction(_ call: CAPPluginCall) {
        if let action = pendingAction {
            pendingAction = nil
            call.resolve(action)
        } else {
            call.resolve(["action": "none"])
        }
    }

    @objc func getNotificationPermission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let granted = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
            call.resolve(["granted": granted])
        }
    }

    @objc func requestNotificationPermission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            if settings.authorizationStatus != .notDetermined {
                call.resolve(["granted": settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional])
                return
            }
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, error in
                if let error = error { call.reject(error.localizedDescription); return }
                call.resolve(["granted": granted])
            }
        }
    }

    @objc func endCall(_ call: CAPPluginCall) {
        guard let raw = call.getString("callId"), let uuid = UUID(uuidString: raw) else {
            call.reject("callId không hợp lệ")
            return
        }
        let controller = CXCallController()
        let transaction = CXTransaction(action: CXEndCallAction(call: uuid))
        controller.request(transaction) { error in
            if let error = error { call.reject(error.localizedDescription) }
            else { call.resolve(["ok": true]) }
        }
    }

    public func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        guard type == .voIP else { return }
        voipToken = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
        notifyListeners("voipToken", data: ["token": voipToken])
    }

    public func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        if type == .voIP { voipToken = "" }
    }

    public func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
        guard type == .voIP else { completion(); return }
        let data = payload.dictionaryPayload
        let callId = (data["call_id"] as? String) ?? UUID().uuidString
        let uuid = UUID(uuidString: callId) ?? UUID()
        if (data["call_action"] as? String) == "cancel" {
            provider?.reportCall(with: uuid, endedAt: Date(), reason: .remoteEnded)
            calls.removeValue(forKey: uuid)
            completion()
            return
        }
        if let rawExpiry = data["expires_at"] as? String, let expiryMs = Int64(rawExpiry), expiryMs <= Int64(Date().timeIntervalSince1970 * 1000) {
            completion()
            return
        }
        let callerName = (data["caller_name"] as? String) ?? "Thành viên PEAKZONE"
        let callerId = (data["caller_member_id"] as? String) ?? ""
        let video = (data["call_mode"] as? String) == "video"
        calls[uuid] = ["callId": callId, "callerMemberId": callerId, "callerName": callerName, "video": video]
        notifyListeners("incomingCall", data: ["callId": callId, "callerMemberId": callerId, "callerName": callerName, "video": video])

        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: callerName)
        update.localizedCallerName = callerName
        update.hasVideo = video
        update.supportsDTMF = false
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false

        provider?.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
            if let error = error {
                NSLog("[PEAKZONE CallKit] report incoming call failed: %@", error.localizedDescription)
                self?.calls.removeValue(forKey: uuid)
            }
            completion()
        }
    }

    public func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        emit(action: "answer", uuid: action.callUUID)
        action.fulfill()
    }

    public func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        emit(action: "end", uuid: action.callUUID)
        calls.removeValue(forKey: action.callUUID)
        action.fulfill()
    }

    public func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        do { try audioSession.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .allowBluetoothA2DP, .defaultToSpeaker]) }
        catch { NSLog("[PEAKZONE CallKit] audio session: %@", error.localizedDescription) }
    }

    public func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) { }

    public func providerDidReset(_ provider: CXProvider) {
        calls.removeAll()
    }

    private func emit(action: String, uuid: UUID) {
        var data = calls[uuid] ?? [:]
        data["action"] = action
        if data["callId"] == nil { data["callId"] = uuid.uuidString }
        pendingAction = data
        notifyListeners("callAction", data: data)
    }
}
