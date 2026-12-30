# Red privada de mentira para las pruebas (solo Linux, por ejemplo en una sesión en la nube, donde la
# máquina no tiene una IP 192.168.x.x). Crea una interfaz virtual, corre el comando y la quita:
#   unshare -n python3 pruebas/con-red.py npm test
import fcntl, os, socket, struct, subprocess, sys

IP, MASCARA = '192.168.77.1', '255.255.255.0'
TUNSETIFF, IFF_TUN, IFF_NO_PI = 0x400454ca, 0x0001, 0x1000
SIOCSIFADDR, SIOCSIFNETMASK, SIOCSIFFLAGS, UP_RUNNING = 0x8916, 0x891c, 0x8914, 0x41

tun = os.open('/dev/net/tun', os.O_RDWR)  # la interfaz existe mientras esté abierto
fcntl.ioctl(tun, TUNSETIFF, struct.pack('16sH', b'prueba0', IFF_TUN | IFF_NO_PI))
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
direccion = lambda ip: struct.pack('16sH2s4s8s', b'prueba0', socket.AF_INET, b'', socket.inet_aton(ip), b'')
encender = lambda nombre: fcntl.ioctl(s, SIOCSIFFLAGS, struct.pack('16sH14s', nombre, UP_RUNNING, b''))
encender(b'lo')
fcntl.ioctl(s, SIOCSIFADDR, direccion(IP))
fcntl.ioctl(s, SIOCSIFNETMASK, direccion(MASCARA))
encender(b'prueba0')
sys.exit(subprocess.call(sys.argv[1:]))
