// @zhexin/srs: POSIX socket optimizations are unused by the in-memory codec.
package bufio

import (
	"errors"

	"github.com/sagernet/sing/common/buf"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
)

func createSyscallReadWaiter(any) (N.ReadWaiter, bool)                     { return nil, false }
func createVectorisedSyscallReadWaiter(any) (N.VectorisedReadWaiter, bool) { return nil, false }
func createSyscallPacketReadWaiter(any) (N.PacketReadWaiter, bool)         { return nil, false }

type syscallVectorisedWriterFields struct{}

func (*SyscallVectorisedWriter) WriteVectorised([]*buf.Buffer) error { return errors.ErrUnsupported }
func (*SyscallVectorisedPacketWriter) WriteVectorisedPacket([]*buf.Buffer, M.Socksaddr) error {
	return errors.ErrUnsupported
}
