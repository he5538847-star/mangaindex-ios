import re,sys
p='node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptObject.swift'
s=open(p).read()
old='''    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slot), runtime)
      }
    }'''
new='''    let slotBits = UInt(bitPattern: slot)
    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        let s = UnsafeMutablePointer<facebook.jsi.Value>(bitPattern: slotBits)!
        try encode(JavaScriptValue.Slot(s), runtime)
      }
    }'''
assert old in s, "pattern not found"
open(p,'w').write(s.replace(old,new)); print("patched jsi")
