
import cv2

def remove_noise(image):
    return cv2.GaussianBlur(image, (3, 3), 0)
