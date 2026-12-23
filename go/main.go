package main

import (
	"bytes"
	"errors"
	"fmt"
	"unsafe"

	"github.com/sagernet/sing-box/common/srs"
	C "github.com/sagernet/sing-box/constant"
	"github.com/sagernet/sing-box/option"
	"github.com/sagernet/sing/common/json"
)

// A synchronous call owns these buffers until the JS bridge has copied out
// its result. Keeping both slices rooted also protects them from Go's GC.
var input, output []byte

//go:wasmexport reserve
func reserve(n uint32) uint32 {
	input = make([]byte, n)
	return uint32(uintptr(unsafe.Pointer(unsafe.SliceData(input))))
}

//go:wasmexport result
func result() uint32 {
	return uint32(uintptr(unsafe.Pointer(unsafe.SliceData(output))))
}

//go:wasmexport release
func release() { input, output = nil, nil }

//go:wasmexport convert
func convert(mode uint32) (length int32) {
	defer func() {
		if r := recover(); r != nil {
			output = fmt.Appendf(nil, "panic: %v", r)
			length = -int32(len(output))
		}
	}()
	var err error
	if mode == 0 {
		output, err = encode(input)
	} else {
		output, err = decode(input)
	}
	if err != nil {
		output = []byte(err.Error())
		return -int32(len(output))
	}
	return int32(len(output))
}

// requiredVersion mirrors the CLI's recursive downgradeRuleSetVersion logic.
// Version 1 uses a different suffix encoding and is opt-in only.
func requiredVersion(rules []option.HeadlessRule) uint8 {
	version := uint8(C.RuleSetVersion2)
	for i := range rules {
		r := &rules[i]
		if r.Type == C.RuleTypeLogical {
			version = max(version, requiredVersion(r.LogicalOptions.Rules))
			continue
		}
		d := &r.DefaultOptions
		switch {
		case len(d.PackageNameRegex) != 0:
			version = C.RuleSetVersion5
		case (d.NetworkInterfaceAddress != nil && d.NetworkInterfaceAddress.Size() > 0) || len(d.DefaultInterfaceAddress) > 0:
			version = max(version, C.RuleSetVersion4)
		case len(d.NetworkType) > 0 || d.NetworkIsExpensive || d.NetworkIsConstrained:
			version = max(version, C.RuleSetVersion3)
		}
	}
	return version
}

func hasAdGuard(rules []option.HeadlessRule) bool {
	for i := range rules {
		r := &rules[i]
		if r.Type == C.RuleTypeLogical {
			if hasAdGuard(r.LogicalOptions.Rules) {
				return true
			}
		} else if r.DefaultOptions.AdGuardDomainMatcher != nil {
			return true
		}
	}
	return false
}

func encode(data []byte) ([]byte, error) {
	var source option.PlainRuleSetCompat
	if err := json.Unmarshal(data, &source); err != nil {
		return nil, err
	}
	// Never silently upgrade: srs.Write rejects unsupported fields.
	var out bytes.Buffer
	if err := srs.Write(&out, source.Options, min(source.Version, requiredVersion(source.Options.Rules))); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func decode(data []byte) ([]byte, error) {
	source, err := srs.Read(bytes.NewReader(data), true)
	if err != nil {
		return nil, err
	}
	if source.Version < C.RuleSetVersion1 {
		return nil, fmt.Errorf("unsupported version: %d", source.Version)
	}
	if hasAdGuard(source.Options.Rules) {
		return nil, errors.New("binary AdGuard rules cannot be represented in rule-set JSON")
	}
	return json.Marshal(source)
}

func main() {}
