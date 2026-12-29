use super::{os, window, Outcome};
use crate::picture::Picture;
use std::time::{Duration, Instant};
use windows::core::{factory, Interface};
use windows::Graphics::Capture::{Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureItem};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Win32::Foundation::{HMODULE, HWND};
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE, D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP};
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
    D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;

/// Pictures come from Windows by window, never cut out of the whole screen: another app on top is not in them.
pub struct Capturer {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    winrt: IDirect3DDevice,
}

impl Capturer {
    pub fn new() -> Outcome<Self> {
        let open = |kind: D3D_DRIVER_TYPE| -> windows::core::Result<Self> {
            let (mut device, mut context) = (None, None);
            unsafe {
                D3D11CreateDevice(None, kind, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION,
                    Some(&mut device), None, Some(&mut context))?;
                let device: ID3D11Device = device.unwrap();
                let winrt = CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)?.cast()?;
                Ok(Self { device, context: context.unwrap(), winrt })
            }
        };
        open(D3D_DRIVER_TYPE_HARDWARE).or_else(|_| open(D3D_DRIVER_TYPE_WARP)).map_err(os)
    }

    /// The window and the app's own menus and small windows on top of it.
    pub fn app(&self, hwnd: HWND) -> Outcome<Picture> {
        window::alive(hwnd)?;
        let (left, top, width, height) = window::bounds(hwnd)?;
        let mut picture = Picture::blank(width as usize, height as usize);
        picture.stack(&self.one(hwnd)?, 0, 0);
        let target = window::allowed(hwnd)?;
        // Ghost Bot's bar and its drawing are above its main window, and are not a part of it.
        if !target.shared_host && !super::own_pids().contains(&target.pid) {
            let above: Vec<HWND> = window::stack().into_iter().take_while(|h| *h != hwnd)
                .filter(|h| window::pid(*h) == target.pid && window::alive(*h).is_ok()).collect();
            for other in above.into_iter().rev().take(8) {
                // One that cannot be captured is left out: the click check still sees the real window there.
                if let (Ok((l, t, ..)), Ok(part)) = (window::bounds(other), self.one(other)) {
                    picture.stack(&part, l - left, t - top);
                }
            }
        }
        Ok(picture)
    }

    fn one(&self, hwnd: HWND) -> Outcome<Picture> {
        let take = || -> windows::core::Result<Option<Picture>> {
            let interop = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
            let item: GraphicsCaptureItem = unsafe { interop.CreateForWindow(hwnd)? };
            let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&self.winrt, DirectXPixelFormat::B8G8R8A8UIntNormalized, 1, item.Size()?)?;
            let session = pool.CreateCaptureSession(&item)?;
            // Older Windows does not know these two; the picture is right without them.
            let _ = session.SetIsCursorCaptureEnabled(false);
            let _ = session.SetIsBorderRequired(false);
            session.StartCapture()?;
            let start = Instant::now();
            let mut frame = None;
            while frame.is_none() && start.elapsed() < Duration::from_secs(2) {
                frame = pool.TryGetNextFrame().ok();
                if frame.is_none() {
                    std::thread::sleep(Duration::from_millis(5));
                }
            }
            let picture = frame.map(|f| self.read(&f)).transpose();
            let _ = session.Close();
            let _ = pool.Close();
            picture
        };
        match take() {
            Ok(Some(picture)) => Ok(picture),
            Ok(None) => Err(("failed", "Windows gave no picture of that app.".into())),
            Err(error) => window::alive(hwnd).and(Err(os(error))),
        }
    }

    fn read(&self, frame: &Direct3D11CaptureFrame) -> windows::core::Result<Picture> {
        unsafe {
            let texture: ID3D11Texture2D = frame.Surface()?.cast::<IDirect3DDxgiInterfaceAccess>()?.GetInterface()?;
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            texture.GetDesc(&mut desc);
            let content = frame.ContentSize()?;
            let width = (content.Width.max(1) as usize).min(desc.Width as usize);
            let height = (content.Height.max(1) as usize).min(desc.Height as usize);
            desc.Usage = D3D11_USAGE_STAGING;
            desc.BindFlags = 0;
            desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
            desc.MiscFlags = 0;
            let mut staging = None;
            self.device.CreateTexture2D(&desc, None, Some(&mut staging))?;
            let staging = staging.unwrap();
            self.context.CopyResource(&staging, &texture);
            let mut map = D3D11_MAPPED_SUBRESOURCE::default();
            self.context.Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
            let mut picture = Picture::blank(width, height);
            for y in 0..height {
                let row = std::slice::from_raw_parts((map.pData as *const u8).add(y * map.RowPitch as usize), width * 4);
                for (out, bgra) in picture.rgba[y * width * 4..].as_chunks_mut::<4>().0.iter_mut().zip(row.as_chunks::<4>().0.iter()) {
                    out.copy_from_slice(&[bgra[2], bgra[1], bgra[0], 255]);
                }
            }
            self.context.Unmap(&staging, 0);
            Ok(picture)
        }
    }
}
