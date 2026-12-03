// niente finestra di console accanto all'app su Windows
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    vinili_e_caffe_lib::run()
}
